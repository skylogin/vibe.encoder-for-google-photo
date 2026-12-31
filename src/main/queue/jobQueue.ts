import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
  EncodeOptions,
  EncodePlan,
  Job,
  JobState,
  ProgressSnapshot,
  ToolPaths
} from "../../common/types.js";
import type { JobStatusEvent } from "../../common/ipc.js";
import { DEFAULT_ENCODE_OPTIONS, DEFAULT_TOOL_PATHS } from "../../common/defaults.js";
import { FfmpegRunner } from "../ffmpeg/ffmpegRunner.js";
import { applyCandidate } from "../ffmpeg/encodeCandidates.js";
import { planEncode } from "../ffmpeg/encodePlanner.js";
import type { MediaInfo } from "../ffmpeg/mediaProbe.js";
import { isHdr } from "../ffmpeg/sourceClassifier.js";
import {
  canDropDolbyVision,
  cannotKeepHdrMessage,
  describeHdr,
  dolbyVisionDroppedMessage,
  lostHdrMessage,
  lostHdrTags,
  NO_BASE_LAYER_MESSAGE,
  type HdrInfo
} from "../ffmpeg/hdrMetadata.js";
import { ExifService } from "../exif/exifService.js";
import { exifTempPathFor, pathKey, resolveOutputPath, tempPathFor } from "./outputPaths.js";
import { reorderQueued } from "../../common/reorder.js";
import { formatBytes, savingTextOf } from "../../common/savings.js";
import { KEPT_ORIGINAL_MESSAGE, sizeLimitFor } from "../../common/sizeLimit.js";
import { JobLogger } from "./jobLogger.js";
import type { QueueStore, StoredJob } from "./queueStore.js";

interface QueueEvents {
  progress: (job: Job, progress: ProgressSnapshot) => void;
  status: (job: Job) => void;
  log: (job: Job, message: string) => void;
  paused: (paused: boolean) => void;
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
  /** 있으면 restore()를 부른 뒤부터 목록을 저장한다. */
  store?: QueueStore;
  /** ffmpeg·exiftool이 종료 신호 뒤 끝나기를 기다리는 시간(ms). 테스트에서 줄인다. */
  killGraceMs?: number;
  /** 폴더가 있는 디스크의 여유 공간(byte). 테스트에서 바꿔 끼운다. */
  freeBytes?: (dir: string) => Promise<number>;
}

const diskFreeBytes = async (dir: string) => {
  const { bavail, bsize } = await fs.promises.statfs(dir);
  return bavail * bsize;
};

/** 목록이 바뀐 뒤 저장하기까지 모으는 시간(ms). 파일을 많이 넣어도 한 번만 쓴다. */
const SAVE_DELAY_MS = 200;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** 원본 크기(byte). 읽지 못하면 비워 둔다. 파일이 없는 것은 작업을 시작할 때 실패로 알린다. */
const inputBytesOf = (inputPath: string): number | undefined => {
  try {
    return fs.statSync(inputPath).size;
  } catch {
    return undefined;
  }
};

/** HDR 정보가 남는지 보려고 앞부분만 인코딩하는 길이(초). */
const HDR_TEST_SECONDS = 0.5;

/** 진행 중으로 보는 상태. 이 상태의 작업은 ffmpeg나 exiftool이 돌고 있을 수 있다. */
const ACTIVE_STATES: ReadonlySet<JobState> = new Set([
  "analyzing",
  "running",
  "postprocess",
  "verifying",
  "canceling"
]);

/**
 * 작업 순서와 상태를 관리한다.
 * 로그는 JobLogger, 잠자기 방지는 PowerControl이 맡는다.
 */
export class JobQueue extends EventEmitter {
  private readonly jobs: Job[] = [];
  private maxConcurrency = 1;
  private running = 0;
  /** 사용자가 멈춘 상태. resume이나 startJob만 푼다. */
  private userPaused = false;
  /** 앱 종료 중이면 새 작업을 시작하지 않는다. */
  private shuttingDown = false;
  private readonly ffmpeg: FfmpegRunner;
  private readonly exif: ExifService;
  private readonly power?: PowerControl;
  private readonly canceling = new Set<string>();
  /** 분석이나 후처리(exiftool) 중인 작업을 끝내는 신호. */
  private readonly aborters = new Map<string, AbortController>();
  private readonly heartbeat: ReturnType<typeof setInterval>;
  /** 작업별 임시 출력 파일. 취소·실패 시 이 파일만 지운다. */
  private readonly tempOutputs = new Map<string, string>();
  private readonly logger: JobLogger;
  private readonly freeBytes: (dir: string) => Promise<number>;
  private readonly store?: QueueStore;
  /** 저장해도 되는 상태. 저장된 목록을 읽기 전과 종료를 시작한 뒤에는 쓰지 않는다. */
  private canSave = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: JobQueueOptions) {
    super();
    const tools = { ...DEFAULT_TOOL_PATHS, ...options.tools };
    this.ffmpeg = new FfmpegRunner({
      ffmpegPath: tools.ffmpeg,
      ffprobePath: tools.ffprobe,
      killGraceMs: options.killGraceMs
    });
    this.exif = new ExifService(tools.exiftool, options.killGraceMs);
    this.freeBytes = options.freeBytes ?? diskFreeBytes;
    this.power = options.power;
    this.store = options.store;
    this.logger = new JobLogger(options.logsDir);

    // heartbeat: 이벤트가 빠져도 renderer가 상태를 다시 맞추게 한다.
    // 실패 판정은 runJob의 결과만 따른다. 여기서 상태를 바꾸면 실행 중인 작업과 충돌한다.
    this.heartbeat = setInterval(() => {
      this.jobs.forEach((job) => {
        if (job.state === "analyzing" || job.state === "running") {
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
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  /**
   * 지난 실행에서 끝내지 못한 작업을 되살리고, 이때부터 목록을 저장한다.
   * 인코딩하던 작업은 처음부터 다시 한다. 갑자기 꺼져서 남은 임시 파일은 지운다.
   */
  restore() {
    if (!this.store || this.canSave) return;
    const stored = this.store.load();
    if (stored.paused) this.setPaused(true);
    for (const { tempPath, ...job } of stored.jobs) {
      if (tempPath) {
        this.removeFile(tempPath);
        this.removeFile(exifTempPathFor(tempPath));
      }
      this.jobs.push({
        ...job,
        inputBytes: inputBytesOf(job.inputPath),
        outputPath: "",
        updatedAt: Date.now(),
        progress: { percent: 0, outTimeMs: 0 },
        logs: [],
        logPath: this.logger.logPathFor(job.id)
      });
    }
    this.canSave = true;
    this.tick();
  }

  /** 다음 실행에서 되살릴 작업만 고른다. 끝났거나 취소한 작업은 뺀다. */
  private storedJobs(): StoredJob[] {
    return this.jobs.flatMap((job): StoredJob[] => {
      const active = ACTIVE_STATES.has(job.state) && job.state !== "canceling";
      if (!active && job.state !== "queued" && job.state !== "failed") return [];
      return [
        {
          id: job.id,
          inputPath: job.inputPath,
          encodeOptions: { ...DEFAULT_ENCODE_OPTIONS, ...job.encodeOptions },
          createdAt: job.createdAt,
          state: job.state === "failed" ? "failed" : "queued",
          interrupted: active || job.interrupted || undefined,
          tempPath: active ? this.tempOutputs.get(job.id) : undefined,
          error: job.error
        }
      ];
    });
  }

  /** 목록이 바뀌면 부른다. 잠깐 모았다가 한 번에 쓴다. */
  private scheduleSave() {
    if (!this.canSave || this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.saveNow(), SAVE_DELAY_MS);
    this.saveTimer.unref?.();
  }

  private saveNow() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.canSave) this.store?.save({ jobs: this.storedJobs(), paused: this.userPaused });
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
      progress: { percent: 0, outTimeMs: 0 },
      encodeOptions: partial.encodeOptions,
      inputBytes: inputBytesOf(partial.inputPath ?? ""),
      logs: [],
      logPath: this.logger.logPathFor(id)
    };
    this.jobs.push(job);
    this.scheduleSave();
    this.tick();
  }

  setMaxConcurrency(value: number) {
    this.maxConcurrency = Math.max(1, value);
    this.tick();
  }

  reorderQueued(idOrder: string[]) {
    const reordered = reorderQueued(this.jobs, idOrder);
    this.jobs.length = 0;
    this.jobs.push(...reordered);
    this.scheduleSave();
  }

  /** 다음 작업을 시작하지 않는다. 인코딩 중인 작업은 끝까지 한다. */
  pause() {
    this.setPaused(true);
  }

  resume() {
    this.setPaused(false);
    this.tick();
  }

  isPaused(): boolean {
    return this.userPaused;
  }

  private setPaused(paused: boolean) {
    if (this.userPaused === paused) return;
    this.userPaused = paused;
    this.scheduleSave();
    this.emit("paused", paused);
  }

  /**
   * 실패하거나 취소한 작업을 대기 목록 끝에 다시 넣는다. 넣을 때의 옵션을 그대로 쓴다.
   * 이 큐에 없는 작업이면 false를 돌려준다.
   */
  retry(jobId: string): boolean {
    const idx = this.jobs.findIndex((j) => j.id === jobId);
    const job = this.jobs[idx];
    if (!job) return false;
    if (job.state !== "failed" && job.state !== "canceled") return true;
    this.jobs.splice(idx, 1);
    this.jobs.push(job);
    // 지난 실행의 결과를 지운다. 로그는 이어서 쌓는다.
    Object.assign(job, {
      outputPath: "",
      progress: { percent: 0, outTimeMs: 0 },
      warnings: undefined,
      interrupted: undefined,
      startedAt: undefined,
      elapsedMs: undefined,
      plan: undefined,
      result: undefined
    } satisfies Partial<Job>);
    this.transition(job, "queued");
    this.tick();
    return true;
  }

  /** 기다리거나 인코딩하는 원본의 pathKey. 끝났거나 실패·취소한 작업은 넣지 않는다. */
  pendingInputs(): Set<string> {
    return new Set(
      this.jobs
        .filter((j) => j.state === "queued" || (ACTIVE_STATES.has(j.state) && j.state !== "canceling"))
        .map((j) => pathKey(j.inputPath))
    );
  }

  /** ffmpeg나 exiftool이 돌고 있을 수 있는 작업이 있는지 본다. */
  hasActiveJobs(): boolean {
    return this.jobs.some((j) => ACTIVE_STATES.has(j.state));
  }

  /**
   * 앱을 끄기 전에 부른다.
   * 1. 새 작업을 시작하지 않는다.
   * 2. 목록을 저장한다. 진행 중인 작업은 다음에 열 때 처음부터 다시 한다.
   * 3. 진행 중인 ffmpeg·exiftool을 멈춘다.
   * 4. 모든 작업이 끝나거나 timeoutMs가 지나면 남은 임시 파일을 지운다.
   * 원본과 완성된 결과물은 건드리지 않는다.
   */
  async shutdown(timeoutMs = 8000): Promise<void> {
    this.shuttingDown = true;
    this.saveNow();
    // 아래에서 멈추는 작업은 사용자가 취소한 것이 아니다. 취소로 저장하지 않는다.
    this.canSave = false;
    this.jobs
      .filter((j) => ACTIVE_STATES.has(j.state) && j.state !== "canceling")
      .forEach((j) => this.cancel(j.id));

    const deadline = Date.now() + timeoutMs;
    while (this.running > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (this.running > 0) {
      console.warn("[queue] 종료 시간 안에 끝나지 않은 작업이 있다", this.running);
    }
    // 아직 남은 임시 파일을 지운다. 이 큐가 만든 .encoding 파일만 지운다.
    [...this.tempOutputs.keys()].forEach((id) => {
      const job = this.jobs.find((j) => j.id === id);
      if (job) this.removeTempOutput(job);
    });
    this.logger.closeAll();
    this.dispose();
  }

  startJob(jobId: string) {
    this.setPaused(false);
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
    this.scheduleSave();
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
      this.scheduleSave();
      this.emit("status", job);
      return;
    }

    if (ACTIVE_STATES.has(job.state) && job.state !== "canceling") {
      job.state = "canceling";
      this.scheduleSave();
      this.emit("status", job);
      const stopped = this.ffmpeg.stop(jobId);
      // 분석 중이면 다음 시험을 막고, 후처리 중이면 exiftool도 끝낸다.
      const aborter = this.aborters.get(jobId);
      aborter?.abort();
      this.emit(
        "log",
        job,
        `[cancel] stop requested (ffmpeg ${stopped ? "sent" : "not running"}${aborter ? ", exiftool sent" : ""})`
      );
      // 멈춤이 확인될 때까지 다음 작업은 시작하지 않는다. tick이 canceling을 보고 기다린다.
    }
  }

  on<EventName extends keyof QueueEvents>(
    eventName: EventName,
    listener: QueueEvents[EventName]
  ) {
    return super.on(eventName, listener);
  }

  /**
   * 이벤트를 받는 쪽(화면)의 오류가 작업을 멈추지 않게 한다.
   * 몇 시간짜리 인코딩이 화면 문제로 실패하면 안 된다.
   */
  emit(eventName: string | symbol, ...args: unknown[]): boolean {
    try {
      return super.emit(eventName, ...args);
    } catch (error) {
      console.error("[queue] event listener failed", eventName, error);
      return true;
    }
  }

  /** 빈 자리만큼 대기 작업을 시작한다. */
  private tick() {
    while (this.startNext()) {
      // startNext가 false를 돌려줄 때까지 채운다.
    }
  }

  /** 대기 작업 하나를 시작한다. 시작하지 못하면 false. */
  private startNext(): boolean {
    if (this.userPaused || this.shuttingDown) return false;
    // 취소를 기다리는 작업이 있으면 멈춤이 확인될 때까지 새 작업을 시작하지 않는다.
    if (this.canceling.size > 0) return false;
    if (this.running >= this.maxConcurrency) return false;

    const next = this.jobs.find((j) => j.state === "queued");
    if (!next) return false;

    this.running += 1;
    this.power?.acquire(next.encodeOptions?.runCaffeinate ?? false);
    next.startedAt = Date.now();
    this.transition(next, "analyzing");
    this.runJob(next)
      .catch((error) => {
        if (next.state === "canceled" || this.canceling.has(next.id)) {
          this.emit("log", next, "[cancel] job canceled during run");
          this.removeTempOutput(next);
          this.transition(next, "canceled");
          return;
        }
        console.error("[queue] job failed", { id: next.id, error });
        this.removeTempOutput(next);
        this.transition(next, "failed", messageOf(error));
      })
      .finally(() => {
        this.logger.close(next.id);
        this.aborters.delete(next.id);
        this.canceling.delete(next.id);
        this.running -= 1;
        if (this.running === 0) this.power?.release();
        this.tick();
      });
    return true;
  }

  private transition(job: Job, state: JobState, error?: string) {
    job.state = state;
    job.updatedAt = Date.now();
    if (state === "done" && job.startedAt) job.elapsedMs = job.updatedAt - job.startedAt;
    job.error = error;
    this.scheduleSave();
    this.emit("status", job);
  }

  private async runJob(job: Job) {
    const pushLog = (msg: string) => {
      const stamped = `${new Date().toISOString()} ${msg}`;
      this.logger.write(job, stamped);
      this.emit("log", job, stamped);
    };

    const startedAt = Date.now();
    if (job.interrupted) {
      pushLog("[restore] 지난번에 앱이 꺼져서 처음부터 다시 인코딩한다");
      job.interrupted = undefined;
    }
    this.assertInputFile(job.inputPath);
    const copyMetadata = job.encodeOptions?.copyMetadata ?? true;
    const copyTimestamps = job.encodeOptions?.copyTimestamps ?? true;
    // 인코딩은 오래 걸린다. 뒤에서 실패할 조건은 먼저 확인한다.
    if (copyMetadata || copyTimestamps) await this.exif.assertAvailable();
    await this.checkDiskSpace(job, pushLog);
    if (this.canceling.has(job.id)) throw new Error("canceled before encode");
    // 출력 경로는 main이 정한다. 원본과 기존 파일은 절대 덮어쓰지 않는다.
    const finalPath = this.pickOutputPath(job);
    if (finalPath !== job.outputPath) {
      pushLog(`[output] 새 파일을 만들면 저장할 경로: ${finalPath}`);
    }
    job.outputPath = finalPath;
    const tempPath = tempPathFor(finalPath);
    this.tempOutputs.set(job.id, tempPath);
    this.scheduleSave();
    this.emit("status", job);

    const media = await this.ffmpeg.probe(job.inputPath, pushLog);
    const durationMs = media.durationMs;
    if (!durationMs) {
      pushLog("[info] duration not detected; ETA may be unavailable");
    }
    pushLog(
      `[color] primaries=${media.color.primaries ?? "-"} transfer=${media.color.transfer ?? "-"} space=${media.color.space ?? "-"}`
    );
    if (media.streams) {
      const audio = media.streams.audio.map((i) => `#${i}`).join(", ") || "없음";
      pushLog(`[streams] 영상 #${media.streams.video}, 오디오 ${audio}`);
      media.streams.skipped.forEach((s) => pushLog(`[streams] 제외: ${s}`));
    }
    if (this.canceling.has(job.id)) throw new Error("canceled before encode");

    // 취소하면 분석과 후처리(exiftool)를 끝낸다. 오류는 startNext의 catch가 canceled로 처리한다.
    const aborter = new AbortController();
    this.aborters.set(job.id, aborter);

    const inputBytes = fs.statSync(job.inputPath).size;
    const maxBytes = sizeLimitFor(inputBytes);
    const options = { ...DEFAULT_ENCODE_OPTIONS, ...job.encodeOptions };
    const hdr = isHdr(media)
      ? await this.inspectHdr(job, options, media, tempPath, pushLog)
      : undefined;
    if (this.canceling.has(job.id)) throw new Error("canceled before encode");
    if (hdr?.keepReason) {
      this.keepOriginal(job, inputBytes, pushLog, hdr.keepReason);
      return;
    }
    const plan = await this.plan(job, options, media, inputBytes, aborter.signal, pushLog);
    if (this.canceling.has(job.id)) throw new Error("canceled before encode");
    if (plan.action === "keep") {
      this.keepOriginal(job, inputBytes, pushLog, plan.reason);
      return;
    }

    this.transition(job, "running");
    const outcome = await this.ffmpeg.run(
      { ...job, encodeOptions: applyCandidate(options, plan.candidate) },
      (progress) => {
        job.progress = progress;
        this.emit("progress", job, progress);
      },
      pushLog,
      { durationMs, outputPath: tempPath, color: media.color, streams: media.streams, maxBytes }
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
      return;
    }

    // 원본보다 충분히 작지 않으면 메타 복사를 하지 않고 끝낸다.
    if (outcome === "size-limit" || fs.statSync(tempPath).size > maxBytes) {
      this.keepOriginal(job, inputBytes, pushLog);
      return;
    }

    if (hdr?.source) {
      const lost = await this.checkHdrOutput(job, hdr.source, tempPath, pushLog);
      this.throwIfCanceled(job);
      if (lost) {
        this.keepOriginal(job, inputBytes, pushLog, lost);
        return;
      }
    }

    this.transition(job, "postprocess");
    const copied = await this.copyMetadata(
      job,
      tempPath,
      { copyMetadata, copyTimestamps },
      aborter.signal,
      pushLog
    );
    this.throwIfCanceled(job);
    if (copied && copyTimestamps) this.checkTimestamps(job, tempPath, startedAt, pushLog);

    if (copied && copyMetadata) {
      this.transition(job, "verifying");
      await this.verifyMetadata(job, tempPath, aborter.signal, pushLog);
      this.throwIfCanceled(job);
    }

    // 메타를 복사하면 결과물이 조금 커진다. 저장하기 전에 한 번 더 본다.
    if (fs.statSync(tempPath).size > maxBytes) {
      this.keepOriginal(job, inputBytes, pushLog);
      return;
    }

    this.commitOutput(job, tempPath, pushLog);
    this.recordEncoded(job, inputBytes, pushLog);
    this.finish(job);
  }

  /**
   * 인코딩하기 전에 HDR 정보를 지킬 수 있는지 본다. 지킬 수 없으면 keepReason을 돌려준다.
   * 오래된 ffmpeg(6.1 등)는 HDR 밝기 정보를 버린다. 앞부분만 빠르게 인코딩해 보면
   * 몇 시간을 쓰지 않고 미리 알 수 있다. 시험 파일은 작업의 임시 파일 자리에 쓴다.
   */
  private async inspectHdr(
    job: Job,
    options: EncodeOptions,
    media: MediaInfo,
    tempPath: string,
    log: (msg: string) => void
  ): Promise<{ source?: HdrInfo; keepReason?: string }> {
    let source: HdrInfo;
    try {
      source = await this.ffmpeg.readHdr(job.inputPath);
    } catch (error) {
      log(`[hdr] 원본의 HDR 정보를 읽지 못함: ${messageOf(error)}`);
      this.addWarning(job, "원본의 HDR 정보를 읽지 못해 결과물과 비교하지 못했습니다");
      return {};
    }
    log(`[hdr] 원본: ${describeHdr(source)}`);
    if (source.dolbyVision && !canDropDolbyVision(source.dolbyVision)) {
      return { source, keepReason: NO_BASE_LAYER_MESSAGE };
    }
    if (source.tags.size === 0) return { source };
    try {
      await this.ffmpeg.run(
        { ...job, encodeOptions: { ...options, preset: "ultrafast" } },
        () => {},
        undefined,
        { outputPath: tempPath, color: media.color, streams: media.streams, seconds: HDR_TEST_SECONDS }
      );
      const lost = lostHdrTags(source, await this.ffmpeg.readHdr(tempPath));
      if (lost.length > 0) return { source, keepReason: cannotKeepHdrMessage(lost, options.encoder) };
      log("[hdr] 이 ffmpeg는 원본의 HDR 정보를 남긴다");
    } catch (error) {
      // 여기서 막지 않는다. 다 인코딩한 뒤에 한 번 더 확인한다.
      log(`[hdr] 미리 확인하지 못함: ${messageOf(error)}`);
    }
    return { source };
  }

  /** 결과물에 HDR 정보가 남았는지 본다. 빠졌으면 원본을 유지할 이유를 돌려준다. */
  private async checkHdrOutput(
    job: Job,
    source: HdrInfo,
    tempPath: string,
    log: (msg: string) => void
  ): Promise<string | null> {
    try {
      const output = await this.ffmpeg.readHdr(tempPath);
      log(`[hdr] 결과물: ${describeHdr(output)}`);
      const lost = lostHdrTags(source, output);
      if (lost.length > 0) return lostHdrMessage(lost);
      if (source.dolbyVision && !output.dolbyVision) {
        this.addWarning(job, dolbyVisionDroppedMessage(source.dolbyVision));
      }
    } catch (error) {
      log(`[hdr] 결과물의 HDR 정보를 읽지 못함: ${messageOf(error)}`);
      this.addWarning(job, "결과물에 HDR 정보가 남았는지 확인하지 못했습니다");
    }
    return null;
  }

  /** 이 영상에 쓸 명령을 고르고, 화면에서 볼 수 있게 작업에 남긴다. */
  private async plan(
    job: Job,
    options: EncodeOptions,
    media: MediaInfo,
    inputBytes: number,
    signal: AbortSignal,
    log: (msg: string) => void
  ): Promise<EncodePlan> {
    const plan = await planEncode({
      options,
      media,
      inputBytes,
      signal,
      log,
      sample: (sampleOptions, segment) =>
        this.ffmpeg.sample(job.id, job.inputPath, sampleOptions, {
          segment,
          color: media.color,
          videoIndex: media.streams?.video
        })
    });
    job.plan = plan;
    return plan;
  }

  private finish(job: Job) {
    job.progress = { ...(job.progress ?? { outTimeMs: 0 }), percent: 100, etaMs: undefined };
    this.emit("progress", job, job.progress);
    this.transition(job, "done");
  }

  private throwIfCanceled(job: Job) {
    if (this.canceling.has(job.id)) throw new Error("canceled during postprocess");
  }

  /**
   * 메타와 파일 시각을 복사한다. 성공하면 true를 돌려준다.
   * 실패해도 인코딩 결과는 남긴다. exiftool은 새 파일을 다 쓴 뒤에만 결과물을 바꾸므로
   * 실패하면 결과물은 인코딩한 그대로다.
   */
  private async copyMetadata(
    job: Job,
    tempPath: string,
    options: { copyMetadata: boolean; copyTimestamps: boolean },
    signal: AbortSignal,
    log: (msg: string) => void
  ): Promise<boolean> {
    try {
      await this.exif.copyMetadata(job.inputPath, tempPath, options, signal);
      return true;
    } catch (error) {
      if (signal.aborted) throw error;
      log(`[exif] 메타 복사 실패(결과물은 유지): ${messageOf(error)}`);
      this.addWarning(job, "메타 복사 실패. 인코딩 결과는 남겼습니다. 로그를 확인하세요");
      this.removeFile(exifTempPathFor(tempPath));
      return false;
    }
  }

  /**
   * 파일 시각이 촬영일로 바뀌었는지 본다.
   * 촬영일은 작업 시작보다 앞이다. 시작 뒤 시각이 남아 있으면 바뀌지 않은 것이다.
   */
  private checkTimestamps(
    job: Job,
    tempPath: string,
    startedAt: number,
    log: (msg: string) => void
  ) {
    if (fs.statSync(tempPath).mtimeMs < startedAt) return;
    const message = "파일 시각을 촬영일로 바꾸지 못했습니다";
    log(`[verify] 경고: ${message}. 원본에 촬영일이 없을 수 있습니다.`);
    this.addWarning(job, message);
  }

  /**
   * 여유 공간이 원본 크기보다 작으면 경고한다.
   * 메타 복사는 결과물을 한 번 더 쓰므로 결과물의 두 배가 필요하다.
   * 결과물 크기는 미리 알 수 없어서 막지는 않는다.
   */
  private async checkDiskSpace(job: Job, log: (msg: string) => void) {
    try {
      const inputSize = fs.statSync(job.inputPath).size;
      const free = await this.freeBytes(path.dirname(job.inputPath));
      if (free >= inputSize) return;
      const message = `디스크 여유 공간(${formatBytes(free)})이 원본(${formatBytes(inputSize)})보다 작습니다`;
      log(`[disk] 경고: ${message}. 인코딩이 중간에 실패할 수 있습니다.`);
      this.addWarning(job, message);
    } catch (error) {
      log(`[disk] 여유 공간 확인 실패: ${messageOf(error)}`);
    }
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
      if (lost.length === 0) {
        log("[verify] 주요 메타 확인 완료");
      } else {
        log(`[verify] 경고: 원본의 메타가 결과물에 없거나 다릅니다: ${lost.join(", ")}`);
        this.addWarning(job, `메타 누락: ${lost.join(", ")}`);
      }
    } catch (error) {
      if (signal.aborted) throw error;
      log(`[verify] 메타 확인 실패(결과물은 유지): ${messageOf(error)}`);
    }
  }

  /** Finder에서 보일 파일. 결과물이 있으면 결과물, 없으면 원본이다. 둘 다 없으면 null이다. */
  fileToReveal(jobId: string): string | null {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) return null;
    const output = job.state === "done" ? job.outputPath : "";
    return [output, job.inputPath].find((p) => p && fs.existsSync(p)) ?? null;
  }

  /** 화면에 보낼 작업 목록. 로그 줄은 빼고 큐 순서대로 돌려준다. */
  listJobs(): JobStatusEvent[] {
    return this.jobs.map(({ logs: _logs, ...rest }) => ({ ...rest }));
  }

  /** 화면에 보일 경고를 남긴다. 결과물은 그대로 둔다. */
  private addWarning(job: Job, message: string) {
    job.warnings = [...(job.warnings ?? []), message];
  }

  /**
   * 새 파일을 만들지 않고 원본을 유지한다. 실패가 아니므로 done으로 끝낸다.
   * 이미 잘 압축된 영상은 다시 인코딩하면 커질 수 있다.
   */
  private keepOriginal(
    job: Job,
    inputBytes: number,
    log: (msg: string) => void,
    reason?: string
  ) {
    this.removeTempOutput(job);
    log(`[size] 원본 유지(${formatBytes(inputBytes)}): ${reason ?? KEPT_ORIGINAL_MESSAGE}`);
    job.outputPath = "";
    // 앞에서 남긴 경고는 만들지 않은 결과물에 대한 것이라 지운다.
    job.warnings = undefined;
    job.result = { kind: "kept-original", inputBytes, reason };
    this.finish(job);
  }

  private recordEncoded(job: Job, inputBytes: number, log: (msg: string) => void) {
    const outputBytes = fs.statSync(job.outputPath).size;
    job.result = { kind: "encoded", inputBytes, outputBytes };
    log(`[size] ${savingTextOf(job)}`);
  }

  deleteJob(jobId: string) {
    const idx = this.jobs.findIndex((j) => j.id === jobId);
    if (idx === -1) return;
    const [job] = this.jobs.splice(idx, 1);
    this.scheduleSave();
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
      .filter((j) => j.id !== exceptId && ACTIVE_STATES.has(j.state))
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
    this.removeFile(tempPath);
    // exiftool이 강제로 끝나면 이 파일이 남고, 다음 메타 복사를 막는다.
    this.removeFile(exifTempPathFor(tempPath));
  }

  private removeFile(filePath: string) {
    try {
      fs.rmSync(filePath, { force: true });
    } catch (error) {
      console.warn("[queue] failed to remove file", filePath, error);
    }
  }
}
