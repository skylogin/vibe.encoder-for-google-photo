import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Job } from "../../common/types.js";
import { JobLogger, MEMORY_LOG_LINES } from "./jobLogger.js";

const makeJob = (logger: JobLogger, id = "job-1"): Job => ({
  id,
  inputPath: "/in",
  outputPath: "/out",
  createdAt: 0,
  updatedAt: 0,
  state: "running",
  logs: [],
  logPath: logger.logPathFor(id)
});

const settle = (logger: JobLogger, job: Job) =>
  new Promise<void>((resolve) => {
    logger.close(job.id);
    setTimeout(resolve, 50);
  });

describe("JobLogger", () => {
  it("메모리에는 최근 줄만 남긴다", () => {
    const logger = new JobLogger(fs.mkdtempSync(path.join(os.tmpdir(), "log-")));
    const job = makeJob(logger);
    for (let i = 0; i < MEMORY_LOG_LINES + 10; i++) logger.write(job, `line ${i}`);
    expect(job.logs).toHaveLength(MEMORY_LOG_LINES);
    expect(job.logs?.[0]).toBe("line 10");
  });

  it("작업 로그와 all.log에 기록하고 다시 읽는다", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "log-"));
    const logger = new JobLogger(dir);
    const job = makeJob(logger);
    logger.write(job, "a");
    logger.write(job, "b");
    await settle(logger, job);
    expect(await logger.read(job)).toEqual(["a", "b"]);
    expect(fs.readFileSync(path.join(dir, "all.log"), "utf8")).toContain("[job-1] a");
  });

  it("로그 파일 이름에서 위험한 글자를 지운다", () => {
    const logger = new JobLogger(fs.mkdtempSync(path.join(os.tmpdir(), "log-")));
    expect(path.basename(logger.logPathFor("../../etc/passwd"))).toBe(".._.._etc_passwd.log");
    expect(path.dirname(logger.logPathFor("../../etc/passwd"))).toBe(logger.logsDir);
  });
});
