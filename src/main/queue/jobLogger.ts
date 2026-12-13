import fs from "node:fs";
import path from "node:path";
import type { Job } from "../../common/types.js";

/** 메모리에 두는 작업별 로그 줄 수. */
export const MEMORY_LOG_LINES = 500;

/**
 * 작업 로그를 메모리(최근 N줄)와 파일(작업별 + all.log)에 기록한다.
 * 파일 쓰기는 스트림으로 비동기 처리해 main 프로세스를 막지 않는다.
 */
export class JobLogger {
  private readonly streams = new Map<string, fs.WriteStream>();
  private allStream: fs.WriteStream | null = null;
  readonly allLogPath: string;

  constructor(readonly logsDir: string) {
    fs.mkdirSync(logsDir, { recursive: true });
    this.allLogPath = path.join(logsDir, "all.log");
  }

  logPathFor(jobId: string): string {
    // id는 renderer에서 올 수 있으므로 파일 이름에 안전한 글자만 남긴다.
    const safe = jobId.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
    return path.join(this.logsDir, `${safe}.log`);
  }

  write(job: Job, message: string) {
    const logs = (job.logs ??= []);
    logs.push(message);
    if (logs.length > MEMORY_LOG_LINES) logs.splice(0, logs.length - MEMORY_LOG_LINES);

    if (job.logPath) this.streamFor(job.id, job.logPath).write(message + "\n");
    this.all().write(`[${job.id}] ${message}\n`);
  }

  /** 작업이 끝나면 작업 로그 스트림을 닫는다. */
  close(jobId: string) {
    const stream = this.streams.get(jobId);
    if (!stream) return;
    this.streams.delete(jobId);
    stream.end();
  }

  /** 모든 스트림을 닫는다. 앱 종료 때 부른다. */
  closeAll() {
    [...this.streams.keys()].forEach((id) => this.close(id));
    this.allStream?.end();
    this.allStream = null;
  }

  async read(job: Job | undefined): Promise<string[]> {
    if (!job) return [];
    if (job.logPath) {
      try {
        const content = await fs.promises.readFile(job.logPath, "utf8");
        return content.split("\n").filter(Boolean);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          console.warn("[logger] failed to read log file", error);
        }
      }
    }
    return job.logs ?? [];
  }

  async remove(job: Job) {
    this.close(job.id);
    if (!job.logPath) return;
    try {
      await fs.promises.unlink(job.logPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn("[logger] failed to delete log file", error);
      }
    }
  }

  private streamFor(jobId: string, logPath: string) {
    let stream = this.streams.get(jobId);
    if (!stream) {
      stream = fs.createWriteStream(logPath, { flags: "a" });
      stream.on("error", (error) => console.warn("[logger] write failed", logPath, error));
      this.streams.set(jobId, stream);
    }
    return stream;
  }

  private all() {
    if (!this.allStream) {
      this.allStream = fs.createWriteStream(this.allLogPath, { flags: "a" });
      this.allStream.on("error", (error) => console.warn("[logger] write failed", this.allLogPath, error));
    }
    return this.allStream;
  }
}
