import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import type { EncodeOptions, Job, ProgressSnapshot } from "../../common/types.js";
import { LineSplitter, ProgressParser, RingBuffer } from "./progressParser.js";
import {
  buildFfmpegArgs,
  buildSampleArgs,
  buildSpawnCommand,
  parseFrameSizes
} from "./ffmpegArgs.js";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { readHdrInfo, type HdrInfo } from "./hdrMetadata.js";
import { probeFrameData, probeMedia, type ColorInfo, type MediaInfo, type StreamSelection } from "./mediaProbe.js";
import type { SampleSegment } from "./sizePredictor.js";

export interface FfmpegOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  defaultCrf?: number;
  defaultPreset?: string;
  /** SIGTERM 뒤 SIGKILL까지 기다리는 시간(ms). */
  killGraceMs?: number;
}

export interface RunOptions {
  durationMs?: number;
  /** 실제로 쓸 파일 경로(임시 파일). */
  outputPath?: string;
  color?: ColorInfo;
  streams?: StreamSelection;
  /** 앞부분만 인코딩할 길이(초). 없으면 전체다. */
  seconds?: number;
  /** 쓴 크기가 이 값(byte)을 넘으면 인코딩을 멈춘다. */
  maxBytes?: number;
}

/** size-limit: 쓴 크기가 maxBytes를 넘어 멈췄다. 출력 파일은 덜 쓰인 상태다. */
export type RunOutcome = "completed" | "size-limit";

/** 실패 메시지에 넣을 stderr 마지막 줄 수. */
const STDERR_TAIL_LINES = 20;

/** SIGTERM 뒤 이 시간 안에 끝나지 않으면 SIGKILL을 보낸다. */
export const KILL_GRACE_MS = 5000;

export class FfmpegRunner {
  private readonly ffmpegPath: string;
  private readonly ffprobePath?: string;
  private readonly defaultCrf: number;
  private readonly defaultPreset: string;
  private readonly running = new Map<string, ChildProcess>();
  private readonly killGraceMs: number;

  constructor(options?: FfmpegOptions) {
    this.killGraceMs = options?.killGraceMs ?? KILL_GRACE_MS;
    this.ffmpegPath = options?.ffmpegPath ?? "ffmpeg";
    this.ffprobePath = options?.ffprobePath;
    this.defaultCrf = options?.defaultCrf ?? DEFAULT_ENCODE_OPTIONS.crf;
    this.defaultPreset = options?.defaultPreset ?? DEFAULT_ENCODE_OPTIONS.preset;
  }

  async run(
    job: Job,
    onProgress: (progress: ProgressSnapshot) => void,
    onLog?: (message: string) => void,
    runOptions: RunOptions = {}
  ): Promise<RunOutcome> {
    const args = buildFfmpegArgs(
      job,
      { crf: this.defaultCrf, preset: this.defaultPreset },
      {
        outputPath: runOptions.outputPath,
        color: runOptions.color,
        streams: runOptions.streams,
        seconds: runOptions.seconds
      }
    );
    const { command, commandArgs } = buildSpawnCommand(
      this.ffmpegPath,
      args,
      job.encodeOptions?.nice
    );

    const progressParser = new ProgressParser(runOptions.durationMs);
    const stderrLines = new LineSplitter();
    // 실패 메시지에는 마지막 몇 줄만 쓴다. 전체 stderr를 메모리에 쌓지 않는다.
    const stderrTail = new RingBuffer<string>(STDERR_TAIL_LINES);

    const child = spawn(command, commandArgs, {
      stdio: ["ignore", "pipe", "pipe"]
    });
    this.running.set(job.id, child);

    child.on("error", (err) => {
      console.error("[ffmpeg] spawn error", err);
      onLog?.(`[spawn-error] ${String(err)}`);
    });

    const startMsg = `${command} ${commandArgs.join(" ")}`;
    console.log("[ffmpeg] start", startMsg);
    onLog?.(`[start] ${startMsg}`);

    const handleStderrLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      stderrTail.push(trimmed);
      onLog?.(`[stderr] ${trimmed}`);
    };

    // 쓴 크기는 줄어들지 않는다. 한 번 넘으면 끝까지 인코딩해도 결과는 같다.
    // ffmpeg의 -fs는 쓰지 않는다. 중간에서 자른 파일을 성공(종료 코드 0)으로 끝낸다.
    const { maxBytes } = runOptions;
    let overLimit = false;
    const handleProgress = (progress: ProgressSnapshot) => {
      onProgress(progress);
      if (overLimit || maxBytes === undefined || (progress.sizeBytes ?? 0) <= maxBytes) return;
      overLimit = true;
      onLog?.(`[size] 쓴 크기(${progress.sizeBytes})가 한도(${maxBytes})를 넘어 인코딩을 멈춘다`);
      this.stop(job.id);
    };

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      progressParser.push(chunk).forEach(handleProgress);
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderrLines.push(chunk).forEach(handleStderrLine);
    });

    const [code] = (await once(child, "close")) as [number | null, NodeJS.Signals | null];
    progressParser.flush().forEach(handleProgress);
    stderrLines.flush().forEach(handleStderrLine);
    this.running.delete(job.id);
    if (overLimit) return "size-limit";
    if (code !== 0) {
      const tail = stderrTail.toArray().slice(-5).join("\n");
      onLog?.(`[exit ${code}] ${tail}`);
      throw new Error(`ffmpeg exited with code ${code}. stderr tail: ${tail}`);
    }
    onLog?.("[done] ffmpeg completed");
    return "completed";
  }

  /**
   * 영상 일부를 시험 인코딩하고 프레임 크기(byte) 목록을 돌려준다. 파일은 만들지 않는다.
   * stop(jobId)으로 멈출 수 있다. 멈추면 오류를 던진다.
   */
  async sample(
    jobId: string,
    inputPath: string,
    options: EncodeOptions,
    extras: { segment?: SampleSegment; color?: ColorInfo; videoIndex?: number } = {}
  ): Promise<number[]> {
    const { command, commandArgs } = buildSpawnCommand(
      this.ffmpegPath,
      buildSampleArgs(inputPath, options, extras),
      options.nice
    );
    console.log("[ffmpeg] sample", `${command} ${commandArgs.join(" ")}`);
    const child = spawn(command, commandArgs, { stdio: ["ignore", "pipe", "pipe"] });
    this.running.set(jobId, child);
    let stdout = "";
    const stderrLines = new LineSplitter();
    const stderrTail = new RingBuffer<string>(STDERR_TAIL_LINES);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr
      .setEncoding("utf8")
      .on("data", (chunk: string) => stderrLines.push(chunk).forEach((line) => stderrTail.push(line)));
    let code: number | null;
    try {
      [code] = (await once(child, "close")) as [number | null];
    } finally {
      if (this.running.get(jobId) === child) this.running.delete(jobId);
    }
    if (code !== 0) {
      const tail = [...stderrTail.toArray(), ...stderrLines.flush()].slice(-3).join(" / ");
      throw new Error(`ffmpeg 시험이 코드 ${code}로 끝났습니다. ${tail}`);
    }
    return parseFrameSizes(stdout);
  }

  /**
   * ffmpeg에 SIGTERM을 보낸다.
   * 정해진 시간 안에 끝나지 않으면 SIGKILL로 끝낸다.
   */
  stop(jobId: string): boolean {
    const child = this.running.get(jobId);
    if (!child) return false;
    this.running.delete(jobId);
    child.kill("SIGTERM");
    const timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        console.warn("[ffmpeg] SIGTERM 뒤에도 끝나지 않아 SIGKILL을 보낸다", child.pid);
        child.kill("SIGKILL");
      }
    }, this.killGraceMs);
    timer.unref?.();
    child.once("exit", () => clearTimeout(timer));
    return true;
  }

  isRunning(jobId: string): boolean {
    return this.running.has(jobId);
  }

  /** ffprobe로 길이와 색 정보를 비동기로 읽는다. */
  probe(inputPath: string, onWarn?: (message: string) => void): Promise<MediaInfo> {
    return probeMedia(this.ffmpegPath, inputPath, onWarn, this.ffprobePath);
  }

  /** 파일에 있는 HDR 정보를 읽는다. 읽지 못하면 오류를 던진다. */
  readHdr(filePath: string): Promise<HdrInfo> {
    return readHdrInfo(filePath, (target) => probeFrameData(this.ffmpegPath, target, this.ffprobePath));
  }
}
