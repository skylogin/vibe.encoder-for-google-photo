import { spawn } from "node:child_process";
import { once } from "node:events";
import type { Job, ProgressSnapshot } from "../../common/types.js";
import { parseProgressLine } from "./progressParser.js";
import { buildFfmpegArgs, buildSpawnCommand } from "./ffmpegArgs.js";
import { probeMedia, type ColorInfo, type MediaInfo } from "./mediaProbe.js";

export interface FfmpegOptions {
  ffmpegPath?: string;
  defaultCrf?: number;
  defaultPreset?: string;
}

export interface RunOptions {
  durationMs?: number;
  /** 실제로 쓸 파일 경로(임시 파일). */
  outputPath?: string;
  color?: ColorInfo;
}

export class FfmpegRunner {
  private readonly ffmpegPath: string;
  private readonly defaultCrf: number;
  private readonly defaultPreset: string;
  private readonly running = new Map<string, import("node:child_process").ChildProcess>();

  constructor(options?: FfmpegOptions) {
    this.ffmpegPath = options?.ffmpegPath ?? "ffmpeg";
    this.defaultCrf = options?.defaultCrf ?? 24;
    this.defaultPreset = options?.defaultPreset ?? "veryslow";
  }

  async run(
    job: Job,
    onProgress: (progress: ProgressSnapshot) => void,
    onLog?: (message: string) => void,
    runOptions: RunOptions = {}
  ) {
    const { durationMs } = runOptions;
    const startedAt = Date.now();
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

    const stderrBuffer: string[] = [];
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

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      const text = chunk.toString();
      text.split("\n").forEach((line) => {
        const progress = parseProgressLine(line, durationMs);
        if (progress) {
          enhanceEta(progress, durationMs, startedAt);
          onProgress(progress);
        }
      });
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      const text = chunk.toString();
      stderrBuffer.push(text);
      text.split("\n").forEach((line) => {
        const progress = parseProgressLine(line, durationMs);
        if (progress) {
          enhanceEta(progress, durationMs, startedAt);
          onProgress(progress);
        }
        else if (line.trim()) onLog?.(`[stderr] ${line.trim()}`);
      });
    });

    const [code] = (await once(child, "close")) as [number | null, NodeJS.Signals | null];
    this.running.delete(job.id);
    if (code !== 0) {
      const tail = stderrBuffer.slice(-5).join("").trim();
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
    return probeMedia(this.ffmpegPath, inputPath, onWarn);
  }
}

const enhanceEta = (progress: ProgressSnapshot, durationMs: number | undefined, startedAt: number) => {
  if (!durationMs || durationMs <= 0) return;
  progress.percent = Math.min(
    100,
    Math.max(0, progress.percent ?? (progress.outTimeMs / durationMs) * 100)
  );
  const elapsedMs = Date.now() - startedAt;
  if (elapsedMs <= 0) return;
  const speedRealtime = progress.outTimeMs / elapsedMs; // media ms per wall ms
  if (speedRealtime > 0) {
    const remaining = durationMs - progress.outTimeMs;
    if (remaining <= 0) {
      progress.etaMs = 0;
    } else {
      progress.etaMs = Math.max(0, remaining / speedRealtime);
    }
  }
};
