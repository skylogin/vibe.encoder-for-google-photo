import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../common/types.js";
import { JobQueue } from "./jobQueue.js";

/**
 * 실제 ffmpeg 대신 가짜 실행 파일을 PATH 앞에 둔다.
 * - ffprobe: 아이폰 HLG 영상처럼 응답한다.
 * - ffmpeg: 받은 인자를 기록하고 마지막 인자 경로에 파일을 만든다.
 * - exiftool: 실행 횟수를 기록한다.
 */
let binDir: string;
let workDir: string;
let callLog: string;
const originalPath = process.env.PATH;

const writeScript = (name: string, body: string) => {
  const p = path.join(binDir, name);
  fs.writeFileSync(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
};

beforeAll(() => {
  binDir = fs.mkdtempSync(path.join(os.tmpdir(), "enc-bin-"));
  callLog = path.join(binDir, "calls.log");
  writeScript(
    "ffprobe",
    `echo '{"format":{"duration":"2.0"},"streams":[{"codec_type":"video","color_primaries":"bt2020","color_transfer":"arib-std-b67","color_space":"bt2020nc"}]}'`
  );
  writeScript(
    "ffmpeg",
    [
      `echo "ffmpeg $*" >> "${"$"}{CALL_LOG}"`,
      `for last; do :; done`,
      `echo encoded > "$last"`,
      `printf 'out_time=00:00:01.000000\\nprogress=continue\\nout_time=00:00:02.000000\\nprogress=end\\n'`
    ].join("\n")
  );
  writeScript("exiftool", `echo "exiftool $*" >> "${"$"}{CALL_LOG}"`);
  process.env.PATH = `${binDir}${path.delimiter}${originalPath}`;
  process.env.CALL_LOG = callLog;
});

afterAll(() => {
  process.env.PATH = originalPath;
  fs.rmSync(binDir, { recursive: true, force: true });
});

beforeEach(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "enc-work-"));
  fs.writeFileSync(callLog, "");
});

const makeJob = (input: string, postfix: string): Partial<Job> => ({
  id: `job-${Math.random().toString(36).slice(2)}`,
  inputPath: input,
  outputPath: "",
  encodeOptions: {
    crf: 24,
    preset: "veryslow",
    threads: 2,
    nice: 0,
    x265Params: "",
    tagHvc1: true,
    copyMetadata: true,
    copyTimestamps: true,
    outputPostfix: postfix,
    runCaffeinate: false
  }
});

const waitForFinal = (queue: JobQueue, id: string) =>
  new Promise<Job>((resolve) => {
    queue.on("status", (job) => {
      if (job.id === id && ["done", "failed", "canceled"].includes(job.state)) resolve(job);
    });
  });

describe("JobQueue 파일 안전", () => {
  it("이미 있는 출력 파일을 덮어쓰지 않고 새 이름으로 저장한다", async () => {
    const input = path.join(workDir, "IMG_1.MOV");
    const existing = path.join(workDir, "IMG_1_ffp.MOV");
    fs.writeFileSync(input, "original");
    fs.writeFileSync(existing, "keep me");

    const queue = new JobQueue();
    const partial = makeJob(input, "_ffp");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    const job = await done;

    expect(job.state).toBe("done");
    expect(job.outputPath).toBe(path.join(workDir, "IMG_1_ffp (1).MOV"));
    expect(fs.readFileSync(existing, "utf8")).toBe("keep me");
    expect(fs.readFileSync(job.outputPath, "utf8")).toBe("encoded\n");
    expect(fs.existsSync(path.join(workDir, "IMG_1_ffp (1).encoding.MOV"))).toBe(false);
  });

  it("postfix가 비어도 원본을 지우거나 덮어쓰지 않는다", async () => {
    const input = path.join(workDir, "IMG_2.MOV");
    fs.writeFileSync(input, "original");

    const queue = new JobQueue();
    const partial = makeJob(input, "");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    const job = await done;

    expect(job.state).toBe("done");
    expect(fs.readFileSync(input, "utf8")).toBe("original");
    expect(job.outputPath).not.toBe(input);
  });

  it("대기 작업을 취소해도 같은 이름의 기존 파일을 지우지 않는다", () => {
    const input = path.join(workDir, "IMG_3.MOV");
    const existing = path.join(workDir, "IMG_3_ffp.MOV");
    fs.writeFileSync(input, "original");
    fs.writeFileSync(existing, "keep me");

    const queue = new JobQueue();
    queue.pause();
    const partial = { ...makeJob(input, "_ffp"), outputPath: existing };
    queue.enqueue(partial);
    queue.cancel(partial.id!);

    expect(fs.readFileSync(existing, "utf8")).toBe("keep me");
  });

  it("원본의 HLG 색 정보를 넘기고 exiftool은 한 번만 실행한다", async () => {
    const input = path.join(workDir, "IMG_4.MOV");
    fs.writeFileSync(input, "original");

    const queue = new JobQueue();
    const partial = makeJob(input, "_ffp");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    await done;

    const calls = fs.readFileSync(callLog, "utf8").trim().split("\n");
    const ffmpegCall = calls.find((c) => c.startsWith("ffmpeg"));
    expect(ffmpegCall).toContain("-color_trc arib-std-b67");
    expect(ffmpegCall).not.toContain("smpte2084");
    expect(calls.filter((c) => c.startsWith("exiftool"))).toHaveLength(1);
  });

  it("입력 파일이 없으면 실패로 끝내고 아무것도 만들지 않는다", async () => {
    const queue = new JobQueue();
    const partial = makeJob(path.join(workDir, "missing.MOV"), "_ffp");
    const done = waitForFinal(queue, partial.id!);
    vi.spyOn(console, "error").mockImplementation(() => {});
    queue.enqueue(partial);
    const job = await done;
    expect(job.state).toBe("failed");
    expect(fs.readdirSync(workDir)).toEqual([]);
  });
});
