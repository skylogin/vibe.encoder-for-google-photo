import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import type { Job, ProgressSnapshot } from "../../common/types.js";
import { LineSplitter, ProgressParser, RingBuffer } from "./progressParser.js";
import { buildFfmpegArgs, buildSpawnCommand } from "./ffmpegArgs.js";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { probeMedia, type ColorInfo, type MediaInfo } from "./mediaProbe.js";

export interface FfmpegOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  defaultCrf?: number;
  defaultPreset?: string;
}

export interface RunOptions {
  durationMs?: number;
  /** 실제로 쓸 파일 경로(임시 파일). */
  outputPath?: string;
  color?: ColorInfo;
}

/** 실패 메시지에 넣을 stderr 마지막 줄 수. */
const STDERR_TAIL_LINES = 20;

export class FfmpegRunner {
  private readonly ffmpegPath: string;
  private readonly ffprobePath?: string;
  private readonly defaultCrf: number;
  private readonly defaultPreset: string;
  private readonly running = new Map<string, ChildProcess>();

  constructor(options?: FfmpegOptions) {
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
  ) {
    const args = buildFfmpegArgs(
      job,
      { crf: this.defaultCrf, preset: this.defaultPreset },
      { outputPath: runOptions.outputPath, color: runOptions.color }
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

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      progressParser.push(chunk).forEach(onProgress);
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderrLines.push(chunk).forEach(handleStderrLine);
    });

    const [code] = (await once(child, "close")) as [number | null, NodeJS.Signals | null];
    progressParser.flush().forEach(onProgress);
    stderrLines.flush().forEach(handleStderrLine);
    this.running.delete(job.id);
    if (code !== 0) {
      const tail = stderrTail.toArray().slice(-5).join("\n");
      onLog?.(`[exit ${code}] ${tail}`);
      throw new Error(`ffmpeg exited with code ${code}. stderr tail: ${tail}`);
    }
    onLog?.("[done] ffmpeg completed");
  }

  stop(jobId: string): boolean {
    const child = this.running.get(jobId);
    if (!child) return false;
    child.kill("SIGTERM");
    this.running.delete(jobId);
    return true;
  }

  isRunning(jobId: string): boolean {
    return this.running.has(jobId);
  }

  /** ffprobe로 길이와 색 정보를 비동기로 읽는다. */
  probe(inputPath: string, onWarn?: (message: string) => void): Promise<MediaInfo> {
    return probeMedia(this.ffmpegPath, inputPath, onWarn, this.ffprobePath);
  }
}
