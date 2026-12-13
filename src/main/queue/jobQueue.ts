import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Job, JobState, ProgressSnapshot, ToolPaths } from "../../common/types.js";
import { DEFAULT_ENCODE_OPTIONS, DEFAULT_TOOL_PATHS } from "../../common/defaults.js";
import { FfmpegRunner } from "../ffmpeg/ffmpegRunner.js";
import { ExifService } from "../exif/exifService.js";
import { resolveOutputPath, tempPathFor } from "./outputPaths.js";
import { JobLogger } from "./jobLogger.js";

interface QueueEvents {
  progress: (job: Job, progress: ProgressSnapshot) => void;
  status: (job: Job) => void;
  log: (job: Job, message: string) => void;
}

/** 잠자기 방지. main에서는 PowerGuard를 넣는다. */
export interface PowerControl {
  acquire: (useCaffeinate: boolean) => void;
  release: () => void;
}

export interface JobQueueOptions {
  /** 작업 로그 폴더. 앱에서는 userData/logs를 쓴다. */
  logsDir: string;
  tools?: Partial<ToolPaths>;
  power?: PowerControl;
}

/**
 * 작업 순서와 상태를 관리한다.
 * 로그는 JobLogger, 잠자기 방지는 PowerControl이 맡는다.
 */
export class JobQueue extends EventEmitter {
  private readonly jobs: Job[] = [];
  private maxConcurrency = 1;
  private running = 0;
  private paused = false;
  private readonly ffmpeg: FfmpegRunner;
  private readonly exif: ExifService;
  private readonly power?: PowerControl;
  private readonly canceling = new Set<string>();
  /** 후처리(exiftool) 중인 작업을 끝내는 신호. */
  private readonly aborters = new Map<string, AbortController>();
  private readonly heartbeat: ReturnType<typeof setInterval>;
  /** 작업별 임시 출력 파일. 취소·실패 시 이 파일만 지운다. */
  private readonly tempOutputs = new Map<string, string>();
  private readonly logger: JobLogger;

  constructor(options: JobQueueOptions) {
    super();
    const tools = { ...DEFAULT_TOOL_PATHS, ...options.tools };
    this.ffmpeg = new FfmpegRunner({ ffmpegPath: tools.ffmpeg, ffprobePath: tools.ffprobe });
    this.exif = new ExifService(tools.exiftool);
    this.power = options.power;
    this.logger = new JobLogger(options.logsDir);

    // heartbeat: 이벤트가 빠져도 renderer가 상태를 다시 맞추게 한다.
    // 실패 판정은 runJob의 결과만 따른다. 여기서 상태를 바꾸면 실행 중인 작업과 충돌한다.
    this.heartbeat = setInterval(() => {
      this.jobs.forEach((job) => {
        if (job.state === "running") {
          this.emit("status", job);
          if (job.progress) this.emit("progress", job, job.progress);
        }
      });
    }, 5000);
    // heartbeat 때문에 프로세스가 끝나지 못하는 일이 없게 한다.
    this.heartbeat.unref?.();
  }

  /** 타이머를 멈춘다. 앱 종료·테스트에서 부른다. */
  dispose() {
    clearInterval(this.heartbeat);
  }

  enqueue(partial: Partial<Job>) {
    const id = partial.id ?? crypto.randomUUID();
    const job: Job = {
      id,
      inputPath: partial.inputPath ?? "",
      outputPath: partial.outputPath ?? "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      state: "queued",
      preset: partial.preset,
      progress: { percent: 0, outTimeMs: 0 },
      encodeOptions: partial.encodeOptions,
      logs: [],
      logPath: this.logger.logPathFor(id)
    };
    this.jobs.push(job);
    this.tick();
  }

  setMaxConcurrency(value: number) {
    this.maxConcurrency = Math.max(1, value);
    this.tick();
  }

  reorderQueued(idOrder: string[]) {
    const queued = this.jobs.filter((j) => j.state === "queued");
    const queuedMap = new Map(queued.map((j) => [j.id, j]));
    const orderedQueued: Job[] = [];
    idOrder.forEach((id) => {
      const found = queuedMap.get(id);
      if (found) {
        orderedQueued.push(found);
        queuedMap.delete(id);
      }
    });
    // append any queued not in the provided order to preserve them
    queuedMap.forEach((job) => orderedQueued.push(job));

    const nonQueued = this.jobs.filter((j) => j.state !== "queued");
    this.jobs.length = 0;
    this.jobs.push(...nonQueued, ...orderedQueued);
  }

  pause() {
    this.paused = true;
  }

  resume() {
    this.paused = false;
    this.tick();
  }

  startJob(jobId: string) {
    this.paused = false;
    // move target queued job to front
    const idx = this.jobs.findIndex((j) => j.id === jobId);
    if (idx === -1) return;
    const job = this.jobs[idx];
    if (job.state !== "queued") {
      this.tick();
      return;
    }
    this.jobs.splice(idx, 1);
    this.jobs.unshift(job); // ensure it runs next
    this.tick();
  }

  cancel(jobId: string) {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) return;
    this.canceling.add(jobId);

    if (job.state === "queued") {
      // 아직 아무 파일도 쓰지 않았다. 같은 이름의 기존 파일을 지우지 않는다.
      job.state = "canceled";
      this.canceling.delete(jobId);
      this.emit("status", job);
      return;
    }

    if (job.state === "running" || job.state === "postprocess" || job.state === "verifying") {
      job.state = "canceling";
      this.emit("status", job);
      const stopped = this.ffmpeg.stop(jobId);
      // 후처리 중이면 exiftool도 끝낸다.
      const aborter = this.aborters.get(jobId);
      aborter?.abort();
      this.emit(
        "log",
        job,
        `[cancel] stop requested (ffmpeg ${stopped ? "sent" : "not running"}${aborter ? ", exiftool sent" : ""})`
      );
      this.paused = true; // prevent next jobs until stop confirmed
    }
  }

  on<EventName extends keyof QueueEvents>(
    eventName: EventName,
    listener: QueueEvents[EventName]
  ) {
    return super.on(eventName, listener);
  }

  private async tick() {
    if (this.paused) return;
    if (this.running >= this.maxConcurrency) return;

    const next = this.jobs.find((j) => j.state === "queued");
    if (!next) return;

    this.running += 1;
    this.power?.acquire(next.encodeOptions?.runCaffeinate ?? false);
    this.transition(next, "running");
    this.runJob(next)
      .catch((error) => {
        if (next.state === "canceled" || this.canceling.has(next.id)) {
          this.emit("log", next, "[cancel] job canceled during run");
          this.removeTempOutput(next);
          this.transition(next, "canceled");
          this.paused = false;
          return;
        }
        console.error("[queue] job failed", { id: next.id, error });
        this.removeTempOutput(next);
        this.transition(next, "failed", error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        this.logger.close(next.id);
        this.aborters.delete(next.id);
        this.canceling.delete(next.id);
        this.running -= 1;
        if (this.running === 0) {
          this.power?.release();
          // 자동으로 pause를 풀어 다음 큐 진행
          this.paused = false;
        }
        this.tick();
      });
  }

  private transition(job: Job, state: JobState, error?: string) {
    job.state = state;
    job.updatedAt = Date.now();
    job.error = error;
    this.emit("status", job);
  }

  private async runJob(job: Job) {
    const pushLog = (msg: string) => {
      const stamped = `${new Date().toISOString()} ${msg}`;
      this.logger.write(job, stamped);
      this.emit("log", job, stamped);
    };

    this.assertInputFile(job.inputPath);
    // 출력 경로는 main이 정한다. 원본과 기존 파일은 절대 덮어쓰지 않는다.
    const finalPath = this.pickOutputPath(job);
    if (finalPath !== job.outputPath) {
      pushLog(`[output] 출력 경로: ${finalPath}`);
    }
    job.outputPath = finalPath;
    const tempPath = tempPathFor(finalPath);
    this.tempOutputs.set(job.id, tempPath);
    this.emit("status", job);

    const media = await this.ffmpeg.probe(job.inputPath, pushLog);
    const durationMs = media.durationMs;
    if (!durationMs) {
      pushLog("[info] duration not detected; ETA may be unavailable");
    }
    pushLog(
      `[color] primaries=${media.color.primaries ?? "-"} transfer=${media.color.transfer ?? "-"} space=${media.color.space ?? "-"}`
    );
    if (this.canceling.has(job.id)) throw new Error("canceled before encode");

    await this.ffmpeg.run(
      job,
      (progress) => {
        job.progress = progress;
        this.emit("progress", job, progress);
      },
      pushLog,
      { durationMs, outputPath: tempPath, color: media.color }
    );

    // ffmpeg 완료 시 진행률을 확정(ETA 제거)하여 UI에 잔여시간이 남지 않도록 한다.
    if (durationMs) {
      const finalProgress = {
        percent: 100,
        outTimeMs: durationMs,
        etaMs: undefined
      };
      job.progress = finalProgress;
      this.emit("progress", job, finalProgress);
    }

    if (this.canceling.has(job.id)) {
      this.emit("log", job, "[cancel] ffmpeg stopped; marking canceled");
      this.removeTempOutput(job);
      this.transition(job, "canceled");
      this.paused = false;
      return;
    }

    // 후처리 동안 취소하면 exiftool을 끝낸다. 오류는 tick의 catch가 canceled로 처리한다.
    const aborter = new AbortController();
    this.aborters.set(job.id, aborter);
    const copyMetadata = job.encodeOptions?.copyMetadata ?? true;

    this.transition(job, "postprocess");
    await this.exif.copyMetadata(
      job.inputPath,
      tempPath,
      { copyMetadata, copyTimestamps: job.encodeOptions?.copyTimestamps ?? true },
      aborter.signal
    );
    this.throwIfCanceled(job);

    if (copyMetadata) {
      this.transition(job, "verifying");
      await this.verifyMetadata(job, tempPath, aborter.signal, pushLog);
      this.throwIfCanceled(job);
    }

    this.commitOutput(job, tempPath, pushLog);
    job.progress = { ...(job.progress ?? { outTimeMs: 0 }), percent: 100 };
    this.emit("progress", job, job.progress);
    this.transition(job, "done");
  }

  private throwIfCanceled(job: Job) {
    if (this.canceling.has(job.id)) throw new Error("canceled during postprocess");
  }

  /**
   * 주요 메타가 결과물에 옮겨졌는지 본다.
   * 빠진 값이 있어도 결과물은 남긴다. 로그로만 알린다.
   */
  private async verifyMetadata(
    job: Job,
    tempPath: string,
    signal: AbortSignal,
    log: (msg: string) => void
  ) {
    try {
      const lost = await this.exif.verify(job.inputPath, tempPath, signal);
      log(
        lost.length === 0
          ? "[verify] 주요 메타 확인 완료"
          : `[verify] 경고: 원본의 메타가 결과물에 없거나 다릅니다: ${lost.join(", ")}`
      );
    } catch (error) {
      if (signal.aborted) throw error;
      log(`[verify] 메타 확인 실패(결과물은 유지): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  deleteJob(jobId: string) {
    const idx = this.jobs.findIndex((j) => j.id === jobId);
    if (idx === -1) return;
    const [job] = this.jobs.splice(idx, 1);
    if (job) void this.logger.remove(job);
  }

  readJobLog(jobId: string): Promise<string[]> {
    return this.logger.read(this.jobs.find((j) => j.id === jobId));
  }

  async readMetadata(filePath: string) {
    return this.exif.readSummary(filePath);
  }

  /** 원본과 결과물 메타를 exiftool 한 번으로 읽는다. */
  async compareMetadata(sourcePath: string, encodedPath: string) {
    const [source, encoded] = await this.exif.readSummaries([sourcePath, encodedPath]);
    return { source: source ?? {}, encoded: encoded ?? {} };
  }

  private assertInputFile(inputPath: string) {
    if (!path.isAbsolute(inputPath)) {
      throw new Error(`입력 경로가 절대 경로가 아닙니다: ${inputPath}`);
    }
    const stat = fs.statSync(inputPath, { throwIfNoEntry: false });
    if (!stat?.isFile()) {
      throw new Error(`입력 파일을 찾을 수 없습니다: ${inputPath}`);
    }
  }

  /** 다른 진행 중 작업이 쓰려는 최종 경로. */
  private reservedOutputs(exceptId: string): string[] {
    return this.jobs
      .filter(
        (j) =>
          j.id !== exceptId &&
          (j.state === "running" ||
            j.state === "postprocess" ||
            j.state === "verifying" ||
            j.state === "canceling")
      )
      .map((j) => j.outputPath)
      .filter(Boolean);
  }

  private pickOutputPath(job: Job): string {
    return resolveOutputPath({
      inputPath: job.inputPath,
      postfix: job.encodeOptions?.outputPostfix ?? DEFAULT_ENCODE_OPTIONS.outputPostfix,
      exists: (candidate) => fs.existsSync(candidate),
      reserved: this.reservedOutputs(job.id)
    });
  }

  /**
   * 임시 파일을 최종 이름으로 바꾼다.
   * 인코딩 중에 같은 이름의 파일이 생겼으면 새 이름을 고른다.
   */
  private commitOutput(job: Job, tempPath: string, log: (msg: string) => void) {
    let finalPath = job.outputPath;
    if (fs.existsSync(finalPath)) {
      finalPath = this.pickOutputPath(job);
      log(`[output] 같은 이름의 파일이 생겨 새 이름으로 저장: ${finalPath}`);
    }
    fs.renameSync(tempPath, finalPath);
    this.tempOutputs.delete(job.id);
    job.outputPath = finalPath;
  }

  /** 이 작업이 만든 임시 파일만 지운다. 원본과 기존 출력 파일은 건드리지 않는다. */
  private removeTempOutput(job: Job) {
    const tempPath = this.tempOutputs.get(job.id);
    if (!tempPath) return;
    this.tempOutputs.delete(job.id);
    try {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
    } catch (error) {
      console.warn("[queue] failed to remove temp output", tempPath, error);
    }
  }
}
