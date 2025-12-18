import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import type { Job, ProgressSnapshot } from "../../common/types.js";
import { parseProgressLine } from "./progressParser.js";

export interface FfmpegOptions {
  ffmpegPath?: string;
  defaultCrf?: number;
  defaultPreset?: string;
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
    durationMs?: number
  ) {
    const startedAt = Date.now();
    const args = this.buildArgs(job);
    const nice = job.encodeOptions?.nice;
    const command = nice !== undefined ? "nice" : this.ffmpegPath;
    const commandArgs = nice !== undefined ? ["-n", String(nice), this.ffmpegPath, ...args] : args;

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

  probeDurationMs(inputPath: string): number | undefined {
    const candidates = [
      this.ffmpegPath.replace("ffmpeg", "ffprobe"),
      "ffprobe"
    ];
    for (const cmd of candidates) {
      try {
        const probe = spawnSync(cmd, [
          "-v",
          "error",
          "-show_entries",
          "format=duration",
          "-of",
          "default=noprint_wrappers=1:nokey=1",
          inputPath
        ]);
        if (probe.status !== 0) continue;
        const out = probe.stdout?.toString().trim();
        const durSec = out ? Number(out) : NaN;
        if (!Number.isNaN(durSec)) {
          return Math.round(durSec * 1000);
        }
      } catch (error) {
        console.warn("[ffmpeg] duration probe failed for", cmd, error);
      }
    }
    return undefined;
  }

  private buildArgs(job: Job): string[] {
    const preset = job.encodeOptions?.preset ?? job.preset?.preset ?? this.defaultPreset;
    const crf = job.encodeOptions?.crf ?? job.preset?.crf ?? this.defaultCrf;
    const threads = job.encodeOptions?.threads ?? job.preset?.threads;
    const x265Params = job.encodeOptions?.x265Params ?? job.preset?.extraX265Params;
    const tagHvc1 = job.encodeOptions?.tagHvc1 ?? true;

    const args = [
      "-hide_banner",
      "-y",
      "-progress",
      "pipe:1",
      "-i",
      job.inputPath,
      "-map",
      "0",
      "-map",
      "-0:d",
      "-c:v",
      "libx265",
      "-preset",
      preset,
      "-crf",
      String(crf),
      "-pix_fmt",
      "yuv420p10le",
      "-color_primaries",
      "bt2020",
      "-color_trc",
      "smpte2084",
      "-colorspace",
      "bt2020nc",
      "-tag:v",
      tagHvc1 ? "hvc1" : "hevc",
      "-c:a",
      "copy",
      "-map_metadata",
      "0",
      "-movflags",
      "use_metadata_tags"
    ];

    if (threads) {
      args.push("-threads", String(threads));
    }

    if (x265Params) {
      args.push("-x265-params", x265Params);
    }

    args.push(job.outputPath);
    return args;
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
