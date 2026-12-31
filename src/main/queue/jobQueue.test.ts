import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../common/types.js";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { dolbyConfig, makeMov } from "../../testing/makeMov.js";
import { JobQueue, type PowerControl } from "./jobQueue.js";
import { pathKey } from "./outputPaths.js";
import { QueueStore, type StoredJob } from "./queueStore.js";

/**
 * 실제 ffmpeg 대신 가짜 실행 파일을 PATH 앞에 둔다.
 * - ffprobe: 아이폰 HLG 영상처럼 응답한다.
 * - ffmpeg: 받은 인자를 기록하고 마지막 인자 경로에 파일을 만든다.
 * - exiftool: 실행 횟수를 기록한다.
 */
let binDir: string;
let workDir: string;
let logsDir: string;
let callLog: string;
/** 가짜 ffmpeg의 결과물(8바이트)보다 충분히 커서 원본 유지로 끝나지 않는 원본. */
const ORIGINAL = "original".repeat(100);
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
    [
      `if [ -n "${"$"}{FFPROBE_JSON}" ]; then echo "${"$"}{FFPROBE_JSON}"; exit 0; fi`,
      `echo '{"format":{"duration":"2.0"},"streams":[{"codec_type":"video","color_primaries":"bt2020","color_transfer":"arib-std-b67","color_space":"bt2020nc"}]}'`
    ].join("\n")
  );
  writeScript(
    "ffmpeg",
    [
      `echo "ffmpeg $*" >> "${"$"}{CALL_LOG}"`,
      // 시험 인코딩은 파일을 만들지 않고 프레임 크기를 출력한다. 후보마다 SAMPLE_1~3의 크기를 쓴다.
      `case "$*" in *framecrc*)`,
      `  if [ -n "${"$"}{SAMPLE_SLEEP}" ]; then exec sleep "${"$"}{SAMPLE_SLEEP}"; fi`,
      `  if [ -n "${"$"}{SAMPLE_FAIL}" ]; then echo broken >&2; exit 1; fi`,
      `  case "$*" in *"-crf 26"*) size="${"$"}{SAMPLE_3}";; *aq-mode=2*) size="${"$"}{SAMPLE_2}";; *) size="${"$"}{SAMPLE_1}";; esac`,
      `  printf '#tb 0: 1/600\\n0,          0,          0,       20, %8s, 0x01\\n' "$size"`,
      `  exit 0`,
      `esac`,
      `for last; do :; done`,
      // FFMPEG_OUTPUT: 결과물로 이 파일을 복사한다. -t가 있으면 HDR을 미리 보는 짧은 인코딩이다.
      `out="${"$"}{FFMPEG_OUTPUT}"`,
      `case "$*" in *"-t 0.5 "*) out="${"$"}{FFMPEG_TEST_OUTPUT:-$out}";; esac`,
      `if [ -n "$out" ]; then cp "$out" "$last"; else echo encoded > "$last"; fi`,
      // FFMPEG_TOTAL_SIZE: 이만큼 썼다고 알린 뒤, 멈출 때까지 인코딩을 계속하는 것처럼 기다린다.
      `if [ -n "${"$"}{FFMPEG_TOTAL_SIZE}" ]; then`,
      `  printf 'total_size=%s\\nout_time=00:00:01.000000\\nprogress=continue\\n' "${"$"}{FFMPEG_TOTAL_SIZE}"`,
      `  exec sleep 30`,
      `fi`,
      `printf 'out_time=00:00:01.000000\\nprogress=continue\\nout_time=00:00:02.000000\\nprogress=end\\n'`,
      // FFMPEG_SLEEP: 인코딩이 오래 걸리는 것처럼 기다린다. FFMPEG_IGNORE_TERM이면 SIGTERM을 무시한다.
      `if [ -n "${"$"}{FFMPEG_IGNORE_TERM}" ]; then trap '' TERM; fi`,
      `if [ -n "${"$"}{FFMPEG_SLEEP}" ]; then exec sleep "${"$"}{FFMPEG_SLEEP}"; fi`
    ].join("\n")
  );
  // -json: EXIF_JSON 값을 출력한다(없으면 빈 배열).
  // 메타 복사는 실제 exiftool처럼 <파일>_exiftool_tmp를 만들고, 있으면 실패한다.
  // - SIGINT를 받으면 임시 파일을 지우고 끝난다. SIGTERM이면 남긴다.
  // - EXIF_SLEEP: 메타 복사를 그만큼 끈다(후처리 중 취소 시험용).
  // - EXIF_FAIL: 메타 복사가 실패한다. EXIF_NOOP: 파일을 바꾸지 않고 성공으로 끝난다.
  writeScript(
    "exiftool",
    [
      `echo "exiftool $*" >> "${"$"}{CALL_LOG}"`,
      `if [ "$1" = "-ver" ]; then echo 13.68; exit 0; fi`,
      `for last; do :; done`,
      `for arg; do if [ "$arg" = "-json" ]; then echo "${"$"}{EXIF_JSON:-[]}"; exit 0; fi; done`,
      `if [ -n "${"$"}{EXIF_NOOP}" ]; then exit 0; fi`,
      `tmp="${"$"}{last}_exiftool_tmp"`,
      `if [ -e "$tmp" ]; then echo "Error: Temporary file already exists: $tmp" >&2; exit 1; fi`,
      `echo partial > "$tmp"`,
      `trap 'rm -f "$tmp"; exit 1' INT`,
      `if [ -n "${"$"}{EXIF_SLEEP}" ]; then sleep "${"$"}{EXIF_SLEEP}" >/dev/null 2>&1 & wait $!; fi`,
      `if [ -n "${"$"}{EXIF_FAIL}" ]; then echo "Error: broken" >&2; exit 1; fi`,
      `rm -f "$tmp"`,
      // EXIF_GROW: 메타를 복사하면서 결과물이 커진다.
      `if [ -n "${"$"}{EXIF_GROW}" ]; then printf '%*s' "${"$"}{EXIF_GROW}" '' >> "$last"; fi`,
      `touch -t 202601021200 "$last"`
    ].join("\n")
  );
  process.env.PATH = `${binDir}${path.delimiter}${originalPath}`;
  process.env.CALL_LOG = callLog;
});

afterAll(() => {
  process.env.PATH = originalPath;
  fs.rmSync(binDir, { recursive: true, force: true });
});

beforeEach(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "enc-work-"));
  logsDir = fs.mkdtempSync(path.join(os.tmpdir(), "enc-logs-"));
  fs.writeFileSync(callLog, "");
  delete process.env.EXIF_JSON;
  delete process.env.EXIF_SLEEP;
  delete process.env.EXIF_FAIL;
  delete process.env.EXIF_NOOP;
  delete process.env.FFMPEG_SLEEP;
  delete process.env.FFMPEG_IGNORE_TERM;
  delete process.env.FFMPEG_TOTAL_SIZE;
  delete process.env.EXIF_GROW;
  delete process.env.FFPROBE_JSON;
  delete process.env.FFMPEG_OUTPUT;
  delete process.env.FFMPEG_TEST_OUTPUT;
  ["SAMPLE_1", "SAMPLE_2", "SAMPLE_3", "SAMPLE_SLEEP", "SAMPLE_FAIL"].forEach((k) => delete process.env[k]);
});

const queues: JobQueue[] = [];
afterEach(() => {
  queues.splice(0).forEach((q) => q.dispose());
  vi.restoreAllMocks();
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.rmSync(logsDir, { recursive: true, force: true });
});

const newQueue = (power?: PowerControl, killGraceMs?: number) => {
  const queue = new JobQueue({ logsDir, power, killGraceMs });
  queues.push(queue);
  return queue;
};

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
    runCaffeinate: false,
    // 자동 선택은 아래 "명령 자동 선택"에서 따로 본다.
    mode: "manual"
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
    fs.writeFileSync(input, ORIGINAL);
    fs.writeFileSync(existing, "keep me");

    const queue = newQueue();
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
    fs.writeFileSync(input, ORIGINAL);

    const queue = newQueue();
    const partial = makeJob(input, "");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    const job = await done;

    expect(job.state).toBe("done");
    expect(fs.readFileSync(input, "utf8")).toBe(ORIGINAL);
    expect(job.outputPath).not.toBe(input);
  });

  it("대기 작업을 취소해도 같은 이름의 기존 파일을 지우지 않는다", () => {
    const input = path.join(workDir, "IMG_3.MOV");
    const existing = path.join(workDir, "IMG_3_ffp.MOV");
    fs.writeFileSync(input, ORIGINAL);
    fs.writeFileSync(existing, "keep me");

    const queue = newQueue();
    queue.pause();
    const partial = { ...makeJob(input, "_ffp"), outputPath: existing };
    queue.enqueue(partial);
    queue.cancel(partial.id!);

    expect(fs.readFileSync(existing, "utf8")).toBe("keep me");
  });

  it("원본의 HLG 색 정보를 넘기고 exiftool은 한 번만 실행한다", async () => {
    const input = path.join(workDir, "IMG_4.MOV");
    fs.writeFileSync(input, ORIGINAL);

    const queue = newQueue();
    const partial = makeJob(input, "_ffp");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    await done;

    const calls = fs.readFileSync(callLog, "utf8").trim().split("\n");
    const ffmpegCall = calls.find((c) => c.startsWith("ffmpeg"));
    expect(ffmpegCall).toContain("-color_trc arib-std-b67");
    expect(ffmpegCall).not.toContain("smpte2084");
    // 메타 복사는 한 번. 나머지 한 번은 확인용 읽기(-json)다.
    expect(calls.filter((c) => c.includes("-TagsFromFile"))).toHaveLength(1);
  });

  it("입력 파일이 없으면 실패로 끝내고 아무것도 만들지 않는다", async () => {
    const queue = newQueue();
    const partial = makeJob(path.join(workDir, "missing.MOV"), "_ffp");
    const done = waitForFinal(queue, partial.id!);
    vi.spyOn(console, "error").mockImplementation(() => {});
    queue.enqueue(partial);
    const job = await done;
    expect(job.state).toBe("failed");
    expect(fs.readdirSync(workDir)).toEqual([]);
  });
});

describe("JobQueue 취소·확인·전원", () => {
  it("후처리(exiftool) 중에 취소하면 exiftool을 멈추고 결과물을 남기지 않는다", async () => {
    process.env.EXIF_SLEEP = "5";
    const input = path.join(workDir, "IMG_5.MOV");
    fs.writeFileSync(input, ORIGINAL);

    const queue = newQueue();
    const partial = makeJob(input, "_ffp");
    queue.on("status", (job) => {
      if (job.id === partial.id && job.state === "postprocess") queue.cancel(job.id);
    });
    const done = waitForFinal(queue, partial.id!);
    const started = Date.now();
    queue.enqueue(partial);
    const job = await done;

    expect(job.state).toBe("canceled");
    expect(Date.now() - started).toBeLessThan(4000);
    expect(fs.readdirSync(workDir)).toEqual(["IMG_5.MOV"]);
    expect(fs.readFileSync(input, "utf8")).toBe(ORIGINAL);
  });

  it("주요 메타가 빠지면 경고를 남기고 결과물은 유지한다", async () => {
    const input = path.join(workDir, "IMG_6.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const temp = path.join(workDir, "IMG_6_ffp.encoding.MOV");
    process.env.EXIF_JSON = JSON.stringify([
      { SourceFile: input, CreateDate: "2026:01:01 10:00:00", GPSLatitude: "37 deg" },
      { SourceFile: temp, CreateDate: "2026:01:01 10:00:00" }
    ]);

    const queue = newQueue();
    const partial = makeJob(input, "_ffp");
    const logs: string[] = [];
    queue.on("log", (job, message) => {
      if (job.id === partial.id) logs.push(message);
    });
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    const job = await done;

    expect(job.state).toBe("done");
    expect(fs.existsSync(job.outputPath)).toBe(true);
    expect(logs.some((l) => l.includes("[verify] 경고") && l.includes("GPSLatitude"))).toBe(true);
  });

  it("작업하는 동안만 잠자기 방지를 켠다", async () => {
    const input = path.join(workDir, "IMG_7.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const power = { acquire: vi.fn(), release: vi.fn() };

    const queue = newQueue(power);
    const partial = makeJob(input, "_ffp");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    expect(power.acquire).toHaveBeenCalledWith(false);
    await done;
    await new Promise((r) => setTimeout(r, 0));
    expect(power.release).toHaveBeenCalledTimes(1);
  });

  it("로그는 지정한 폴더에 쓴다", async () => {
    const input = path.join(workDir, "IMG_8.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const queue = newQueue();
    const partial = makeJob(input, "_ffp");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    await done;
    expect(fs.readdirSync(logsDir).length).toBeGreaterThan(0);
  });
});

const waitForState = (queue: JobQueue, id: string, state: Job["state"]) =>
  new Promise<Job>((resolve) => {
    queue.on("status", (job) => {
      if (job.id === id && job.state === state) resolve(job);
    });
  });

describe("JobQueue 일시정지·동시 실행·종료", () => {
  it("일시정지는 진행 중 작업이 끝나도 풀리지 않는다", async () => {
    const a = path.join(workDir, "A.MOV");
    const b = path.join(workDir, "B.MOV");
    fs.writeFileSync(a, ORIGINAL);
    fs.writeFileSync(b, ORIGINAL);
    const queue = newQueue();
    const first = makeJob(a, "_ffp");
    const second = makeJob(b, "_ffp");
    const doneA = waitForFinal(queue, first.id!);
    queue.enqueue(first);
    queue.pause();
    queue.enqueue(second);
    await doneA;
    await new Promise((r) => setTimeout(r, 50));
    expect(queue.hasActiveJobs()).toBe(false);
    expect(fs.existsSync(path.join(workDir, "B_ffp.MOV"))).toBe(false);

    const doneB = waitForFinal(queue, second.id!);
    queue.resume();
    expect((await doneB).state).toBe("done");
  });

  it("다시 시작하면 빈 자리만큼 한 번에 시작한다", async () => {
    process.env.FFMPEG_SLEEP = "1";
    const queue = newQueue();
    queue.pause();
    queue.setMaxConcurrency(2);
    const jobs = ["C.MOV", "D.MOV"].map((name) => {
      const input = path.join(workDir, name);
      fs.writeFileSync(input, ORIGINAL);
      return makeJob(input, "_ffp");
    });
    const running = jobs.map((j) => waitForState(queue, j.id!, "running"));
    jobs.forEach((j) => queue.enqueue(j));
    queue.resume();
    const started = await Promise.all(running);
    expect(started).toHaveLength(2);
    await queue.shutdown(3000);
  });

  it("종료하면 인코딩을 멈추고 임시 파일을 지운다", async () => {
    process.env.FFMPEG_SLEEP = "30";
    const input = path.join(workDir, "E.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const queue = newQueue();
    const partial = makeJob(input, "_ffp");
    const running = waitForState(queue, partial.id!, "running");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    await running;
    await new Promise((r) => setTimeout(r, 200));
    expect(queue.hasActiveJobs()).toBe(true);

    const started = Date.now();
    await queue.shutdown(5000);
    expect(Date.now() - started).toBeLessThan(3000);
    expect((await done).state).toBe("canceled");
    expect(fs.readdirSync(workDir)).toEqual(["E.MOV"]);
  });

  it("ffmpeg가 SIGTERM을 무시하면 SIGKILL로 끝낸다", async () => {
    process.env.FFMPEG_SLEEP = "30";
    process.env.FFMPEG_IGNORE_TERM = "1";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const input = path.join(workDir, "F.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const queue = newQueue(undefined, 300);
    const partial = makeJob(input, "_ffp");
    const running = waitForState(queue, partial.id!, "running");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    await running;
    await new Promise((r) => setTimeout(r, 200));

    const started = Date.now();
    queue.cancel(partial.id!);
    expect((await done).state).toBe("canceled");
    expect(Date.now() - started).toBeLessThan(3000);
    expect(fs.readdirSync(workDir)).toEqual(["F.MOV"]);
  });
});

describe("JobQueue 스트림·크기", () => {
  it("모르는 오디오 트랙은 빼고 인코딩하고 로그에 남긴다", async () => {
    process.env.FFPROBE_JSON = JSON.stringify({
      format: { duration: "2.0" },
      streams: [
        { index: 0, codec_type: "video", codec_name: "hevc" },
        { index: 1, codec_type: "audio", codec_name: "aac" },
        { index: 2, codec_type: "audio", codec_tag_string: "apac" }
      ]
    });
    const input = path.join(workDir, "G.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const queue = newQueue();
    const partial = makeJob(input, "_ffp");
    const logs: string[] = [];
    queue.on("log", (job, message) => {
      if (job.id === partial.id) logs.push(message);
    });
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    expect((await done).state).toBe("done");

    const ffmpegCall = fs.readFileSync(callLog, "utf8").split("\n").find((c) => c.startsWith("ffmpeg"));
    expect(ffmpegCall).toContain("-map 0:0 -map 0:1 ");
    expect(ffmpegCall).not.toContain("0:2");
    expect(logs.some((l) => l.includes("[streams] 제외: #2 audio apac"))).toBe(true);
  });

  it("결과물이 원본보다 작으면 새 파일을 남기고 크기를 기록한다", async () => {
    const input = path.join(workDir, "H.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const job = await runOne(newQueue(), input);
    expect(job.state).toBe("done");
    expect(job.warnings ?? []).toEqual([]);
    expect(job.result).toEqual({ kind: "encoded", inputBytes: 800, outputBytes: 8 });
    expect(fs.existsSync(job.outputPath)).toBe(true);
  });

  it("결과물이 원본의 95%보다 크면 메타 복사 없이 원본을 유지한다", async () => {
    // 결과물은 8바이트다. 원본이 8바이트면 한도는 7바이트다.
    const input = path.join(workDir, "I.MOV");
    fs.writeFileSync(input, "original");
    const queue = newQueue();
    const logs: string[] = [];
    queue.on("log", (_job, message) => logs.push(message));
    const job = await runOne(queue, input);

    expect(job.state).toBe("done");
    expect(job.result).toEqual({ kind: "kept-original", inputBytes: 8 });
    expect(job.outputPath).toBe("");
    expect(job.progress?.percent).toBe(100);
    expect(fs.readdirSync(workDir)).toEqual(["I.MOV"]);
    expect(fs.readFileSync(input, "utf8")).toBe("original");
    expect(fs.readFileSync(callLog, "utf8")).not.toContain("-TagsFromFile");
    expect(logs.some((l) => l.includes("[size] 원본 유지"))).toBe(true);
  });

  it("인코딩 중에 한도를 넘으면 멈추고 다음 작업으로 넘어간다", async () => {
    process.env.FFMPEG_TOTAL_SIZE = "761";
    const input = path.join(workDir, "Q.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const queue = newQueue();
    const started = Date.now();
    const job = await runOne(queue, input);

    expect(Date.now() - started).toBeLessThan(5000);
    expect(job.state).toBe("done");
    expect(job.error).toBeUndefined();
    expect(job.result?.kind).toBe("kept-original");
    expect(fs.readdirSync(workDir)).toEqual(["Q.MOV"]);

    delete process.env.FFMPEG_TOTAL_SIZE;
    const next = path.join(workDir, "R.MOV");
    fs.writeFileSync(next, ORIGINAL);
    expect((await runOne(queue, next)).result?.kind).toBe("encoded");
  });

  it("쓴 크기가 한도와 같으면 멈추지 않는다", async () => {
    process.env.FFMPEG_TOTAL_SIZE = "760";
    const input = path.join(workDir, "S.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const queue = newQueue();
    const partial = makeJob(input, "_ffp");
    const done = waitForFinal(queue, partial.id!);
    const progressed = new Promise<void>((resolve) => {
      queue.on("progress", (_job, progress) => {
        if (progress.sizeBytes === 760) resolve();
      });
    });
    queue.enqueue(partial);
    await progressed;
    await new Promise((r) => setTimeout(r, 100));
    expect(queue.hasActiveJobs()).toBe(true);

    // 한도와 상관없이 사용자가 취소하면 취소로 끝난다.
    queue.cancel(partial.id!);
    const job = await done;
    expect(job.state).toBe("canceled");
    expect(job.result).toBeUndefined();
    expect(fs.readdirSync(workDir)).toEqual(["S.MOV"]);
  });

  it("한도를 넘어 멈추는 중에 취소하면 취소로 끝난다", async () => {
    process.env.FFMPEG_TOTAL_SIZE = "5000";
    const input = path.join(workDir, "T.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const queue = newQueue();
    queue.on("log", (job, message) => {
      if (message.includes("한도")) queue.cancel(job.id);
    });
    const job = await runOne(queue, input);
    expect(job.state).toBe("canceled");
    expect(job.result).toBeUndefined();
    expect(fs.readdirSync(workDir)).toEqual(["T.MOV"]);
  });

  it("메타를 복사한 뒤 한도를 넘어도 원본을 유지한다", async () => {
    process.env.EXIF_GROW = "800";
    const input = path.join(workDir, "U.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const job = await runOne(newQueue(), input);
    expect(job.state).toBe("done");
    expect(job.result?.kind).toBe("kept-original");
    expect(job.warnings ?? []).toEqual([]);
    expect(fs.readdirSync(workDir)).toEqual(["U.MOV"]);
  });
});

/** 작업 하나를 끝까지 돌리고 결과를 돌려준다. */
const runOne = async (queue: JobQueue, input: string) => {
  const partial = makeJob(input, "_ffp");
  const done = waitForFinal(queue, partial.id!);
  queue.enqueue(partial);
  return done;
};

describe("JobQueue 인코딩 결과 지키기", () => {
  const writeInput = (name: string) => {
    const input = path.join(workDir, name);
    // 원본 유지로 끝나지 않게 원본을 크게 만든다.
    fs.writeFileSync(input, "x".repeat(1000));
    return input;
  };

  it("화면에 알리다 오류가 나도 작업은 끝까지 간다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const queue = newQueue();
    const done = new Promise<Job>((resolve) => {
      queue.on("status", (job) => {
        if (["done", "failed"].includes(job.state)) resolve(job);
        throw new TypeError("Object has been destroyed");
      });
    });
    queue.on("log", () => {
      throw new TypeError("Object has been destroyed");
    });
    queue.on("progress", () => {
      throw new TypeError("Object has been destroyed");
    });
    queue.enqueue(makeJob(writeInput("J.MOV"), "_ffp"));
    const job = await done;
    expect(job.state).toBe("done");
    expect(fs.existsSync(path.join(workDir, "J_ffp.MOV"))).toBe(true);
  });

  it("메타 복사 중에 취소하면 exiftool 임시 파일도 남기지 않고, 다시 돌리면 끝난다", async () => {
    process.env.EXIF_SLEEP = "5";
    const input = writeInput("K.MOV");
    const queue = newQueue();
    const partial = makeJob(input, "_ffp");
    const temp = path.join(workDir, "K_ffp.encoding.MOV_exiftool_tmp");
    queue.on("status", (job) => {
      if (job.id !== partial.id || job.state !== "postprocess") return;
      // exiftool이 임시 파일을 만든 뒤에 취소한다.
      const timer = setInterval(() => {
        if (!fs.existsSync(temp)) return;
        clearInterval(timer);
        queue.cancel(job.id);
      }, 10);
    });
    const canceled = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    expect((await canceled).state).toBe("canceled");
    expect(fs.readdirSync(workDir)).toEqual(["K.MOV"]);

    delete process.env.EXIF_SLEEP;
    const retried = await runOne(queue, input);
    expect(retried.state).toBe("done");
    expect(retried.warnings ?? []).toEqual([]);
  });

  it("예전에 남은 exiftool 임시 파일이 있으면 지우지 않고 다른 이름을 쓴다", async () => {
    const input = writeInput("L.MOV");
    const leftover = path.join(workDir, "L_ffp.encoding.MOV_exiftool_tmp");
    fs.writeFileSync(leftover, "old");
    const job = await runOne(newQueue(), input);
    expect(job.state).toBe("done");
    expect(job.outputPath).toBe(path.join(workDir, "L_ffp (1).MOV"));
    expect(fs.readFileSync(leftover, "utf8")).toBe("old");
  });

  it("메타 복사가 실패해도 인코딩 결과를 남기고 경고한다", async () => {
    process.env.EXIF_FAIL = "1";
    const job = await runOne(newQueue(), writeInput("M.MOV"));
    expect(job.state).toBe("done");
    expect(job.warnings?.[0]).toContain("메타 복사 실패");
    expect(fs.readFileSync(job.outputPath, "utf8")).toBe("encoded\n");
    expect(fs.readdirSync(workDir).sort()).toEqual(["M.MOV", "M_ffp.MOV"]);
  });

  it("exiftool을 실행할 수 없으면 인코딩을 시작하기 전에 실패한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const queue = new JobQueue({ logsDir, tools: { exiftool: path.join(workDir, "no-exiftool") } });
    queues.push(queue);
    const job = await runOne(queue, writeInput("N.MOV"));
    expect(job.state).toBe("failed");
    expect(job.error).toContain("exiftool을 실행할 수 없습니다");
    expect(fs.readFileSync(callLog, "utf8")).not.toContain("ffmpeg ");
  });

  it("파일 시각이 촬영일로 바뀌지 않았으면 경고한다", async () => {
    process.env.EXIF_NOOP = "1";
    const job = await runOne(newQueue(), writeInput("O.MOV"));
    expect(job.state).toBe("done");
    expect(job.warnings?.[0]).toContain("파일 시각");
  });

  it("디스크 여유 공간이 원본보다 작으면 경고하고 계속한다", async () => {
    const queue = new JobQueue({ logsDir, freeBytes: async () => 10 });
    queues.push(queue);
    const job = await runOne(queue, writeInput("P.MOV"));
    expect(job.state).toBe("done");
    expect(job.warnings?.[0]).toContain("디스크 여유 공간");
  });
});

describe("JobQueue 명령 자동 선택", () => {
  /** 원본은 800바이트다. 80%는 640바이트이고, 시험 크기에는 1.15를 곱한다. */
  const autoJob = (name: string) => {
    const input = path.join(workDir, name);
    fs.writeFileSync(input, ORIGINAL);
    const partial = makeJob(input, "_ffp");
    partial.encodeOptions = { ...DEFAULT_ENCODE_OPTIONS, nice: 0, runCaffeinate: false };
    return partial;
  };
  const run = async (partial: Partial<Job>, queue = newQueue()) => {
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    return done;
  };
  const encodeCalls = () =>
    fs
      .readFileSync(callLog, "utf8")
      .split("\n")
      .filter((c) => c.startsWith("ffmpeg") && !c.includes("framecrc"));

  it("분석한 뒤 고른 명령으로 인코딩하고, 작업의 옵션은 바꾸지 않는다", async () => {
    Object.assign(process.env, { SAMPLE_1: "900", SAMPLE_2: "700", SAMPLE_3: "500" });
    const queue = newQueue();
    // 색 정보가 HLG가 아닌 SDR이어야 화질을 양보하는 후보를 쓴다.
    process.env.FFPROBE_JSON = JSON.stringify({
      format: { duration: "2.0" },
      streams: [{ index: 0, codec_type: "video", codec_name: "h264", color_transfer: "bt709" }]
    });
    const states: string[] = [];
    queue.on("status", (job) => {
      if (states.at(-1) !== job.state) states.push(job.state);
    });
    const job = await run(autoJob("V.MOV"), queue);

    expect(states).toEqual(["analyzing", "running", "postprocess", "verifying", "done"]);
    expect(job.result?.kind).toBe("encoded");
    expect(job.plan?.candidate?.order).toBe(3);
    expect(job.plan?.predictedBytes).toBe(575);
    expect(job.encodeOptions?.crf).toBe(24);
    const [encode] = encodeCalls();
    expect(encode).toContain("-preset veryslow -crf 26");
    expect(encode).toContain("aq-mode=2:aq-strength=1.0");
  });

  it("충분히 줄지 않을 영상은 인코딩하지 않고 원본을 유지한다", async () => {
    process.env.SAMPLE_1 = "790";
    const job = await run(autoJob("W.MOV"));
    expect(job.state).toBe("done");
    expect(job.outputPath).toBe("");
    expect(job.result).toMatchObject({ kind: "kept-original", inputBytes: 800 });
    expect(job.result?.kind === "kept-original" && job.result.reason).toContain("114%");
    expect(encodeCalls()).toEqual([]);
    expect(fs.readdirSync(workDir)).toEqual(["W.MOV"]);
  });

  it("시험이 실패하면 지금 설정으로 인코딩하고 크기 한도는 그대로 지킨다", async () => {
    process.env.SAMPLE_FAIL = "1";
    expect((await run(autoJob("X.MOV"))).result?.kind).toBe("encoded");
    expect(encodeCalls()[0]).toContain("-crf 24");
    process.env.FFMPEG_TOTAL_SIZE = "761";
    expect((await run(autoJob("Y.MOV"))).result?.kind).toBe("kept-original");
  });

  it("분석 중에 취소하면 바로 멈추고 파일을 남기지 않는다", async () => {
    process.env.SAMPLE_SLEEP = "30";
    const queue = newQueue();
    const partial = autoJob("Z.MOV");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    while (!fs.readFileSync(callLog, "utf8").includes("framecrc")) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(queue.hasActiveJobs()).toBe(true);
    const started = Date.now();
    queue.cancel(partial.id!);
    expect((await done).state).toBe("canceled");
    expect(Date.now() - started).toBeLessThan(3000);
    expect(encodeCalls()).toEqual([]);
    expect(fs.readdirSync(workDir)).toEqual(["Z.MOV"]);
  });

  it("분석 중에 앱을 끝내도 시험 프로세스를 멈춘다", async () => {
    process.env.SAMPLE_SLEEP = "30";
    const queue = newQueue();
    const partial = autoJob("AA.MOV");
    const done = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    await new Promise((r) => setTimeout(r, 300));
    const started = Date.now();
    await queue.shutdown(5000);
    expect(Date.now() - started).toBeLessThan(3000);
    expect((await done).state).toBe("canceled");
    expect(fs.readdirSync(workDir)).toEqual(["AA.MOV"]);
  });
});

describe("JobQueue HDR 정보 지키기", () => {
  /** 가짜 ffprobe는 HLG 영상이라고 답한다. */
  const writeMov = (dir: string, name: string, boxes: Record<string, Buffer>, mediaBytes: number) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, makeMov(boxes, { mediaBytes }));
    return file;
  };
  const ambient = { amve: Buffer.alloc(8) };
  const encodes = () =>
    fs.readFileSync(callLog, "utf8").split("\n").filter((c) => c.startsWith("ffmpeg") && !c.includes("-t 0.5"));

  it("ffmpeg가 정보를 남기지 못하면 전체를 인코딩하지 않고 원본을 유지한다", async () => {
    process.env.FFMPEG_OUTPUT = writeMov(logsDir, "plain.mov", {}, 10);
    const job = await runOne(newQueue(), writeMov(workDir, "HA.MOV", ambient, 5000));
    expect(job.state).toBe("done");
    expect(job.result?.kind === "kept-original" && job.result.reason).toContain("주변 밝기 정보");
    expect(encodes()).toEqual([]);
    expect(fs.readdirSync(workDir)).toEqual(["HA.MOV"]);
  });

  it("정보가 남으면 끝까지 인코딩한다", async () => {
    process.env.FFMPEG_OUTPUT = writeMov(logsDir, "hdr.mov", ambient, 10);
    const job = await runOne(newQueue(), writeMov(workDir, "HB.MOV", ambient, 5000));
    expect(job.result?.kind).toBe("encoded");
    expect(job.warnings ?? []).toEqual([]);
    expect(encodes()).toHaveLength(1);
  });

  it("미리 볼 때는 남았는데 결과물에서 빠졌으면 원본을 유지한다", async () => {
    process.env.FFMPEG_TEST_OUTPUT = writeMov(logsDir, "hdr.mov", ambient, 10);
    process.env.FFMPEG_OUTPUT = writeMov(logsDir, "plain.mov", {}, 10);
    const job = await runOne(newQueue(), writeMov(workDir, "HC.MOV", ambient, 5000));
    expect(job.result?.kind === "kept-original" && job.result.reason).toContain("결과물에 HDR");
    expect(fs.readdirSync(workDir)).toEqual(["HC.MOV"]);
  });

  it("Dolby Vision이 빠지면 결과물을 남기고 알린다", async () => {
    process.env.FFMPEG_OUTPUT = writeMov(logsDir, "plain.mov", {}, 10);
    const input = writeMov(workDir, "HD.MOV", { dvvC: dolbyConfig(8, 4) }, 5000);
    const job = await runOne(newQueue(), input);
    expect(job.result?.kind).toBe("encoded");
    expect(job.warnings).toEqual(["Dolby Vision 정보는 빠지고 HLG로 저장했습니다"]);
  });

  it("기본 화면이 없는 Dolby Vision은 인코딩하지 않는다", async () => {
    const input = writeMov(workDir, "HE.MOV", { dvcC: dolbyConfig(5, 0) }, 5000);
    const job = await runOne(newQueue(), input);
    expect(job.result?.kind === "kept-original" && job.result.reason).toContain("Dolby Vision");
    expect(encodes()).toEqual([]);
  });
});

describe("JobQueue 목록 되살리기", () => {
  const openQueue = () => {
    const queue = new JobQueue({ logsDir, store: new QueueStore(logsDir) });
    queues.push(queue);
    return queue;
  };
  const writeInput = (name: string) => {
    const input = path.join(workDir, name);
    fs.writeFileSync(input, ORIGINAL);
    return input;
  };
  const summary = (queue: JobQueue) =>
    queue.listJobs().map((j) => [path.basename(j.inputPath), j.state, j.interrupted ?? false]);

  it("앱을 끄면 하던 작업과 대기 목록이 남고, 다시 열면 이어서 한다", async () => {
    process.env.FFMPEG_SLEEP = "30";
    const first = openQueue();
    first.restore();
    const running = makeJob(writeInput("RA.MOV"), "_ffp");
    const waiting = makeJob(writeInput("RB.MOV"), "_custom");
    const started = waitForState(first, running.id!, "running");
    first.enqueue(running);
    first.enqueue(waiting);
    await started;
    await first.shutdown(5000);
    expect(fs.readdirSync(workDir).sort()).toEqual(["RA.MOV", "RB.MOV"]);

    delete process.env.FFMPEG_SLEEP;
    const second = openQueue();
    second.pause();
    second.restore();
    expect(summary(second)).toEqual([
      ["RA.MOV", "queued", true],
      ["RB.MOV", "queued", false]
    ]);
    const done = [running, waiting].map((j) => waitForFinal(second, j.id!));
    second.resume();
    expect((await Promise.all(done)).map((j) => j.state)).toEqual(["done", "done"]);
    // 넣을 때의 옵션을 그대로 쓴다.
    expect(fs.existsSync(path.join(workDir, "RB_custom.MOV"))).toBe(true);

    // 끝난 작업은 다음에 되살리지 않는다.
    await second.shutdown(1000);
    const third = openQueue();
    third.restore();
    expect(third.listJobs()).toEqual([]);
  });

  it("앱이 갑자기 꺼졌으면 남은 임시 파일만 지우고 다시 인코딩한다", async () => {
    const input = writeInput("RC.MOV");
    const temp = path.join(workDir, "RC_ffp.encoding.MOV");
    fs.writeFileSync(temp, "partial");
    fs.writeFileSync(`${temp}_exiftool_tmp`, "partial");
    fs.writeFileSync(path.join(workDir, "other.encoding.MOV"), "keep");
    const partial = makeJob(input, "_ffp");
    const stored: StoredJob = {
      id: partial.id!,
      inputPath: input,
      encodeOptions: partial.encodeOptions!,
      createdAt: 1,
      state: "queued",
      interrupted: true,
      tempPath: temp
    };
    new QueueStore(logsDir).save({ jobs: [stored], paused: false });
    const queue = openQueue();
    const done = waitForFinal(queue, partial.id!);
    queue.restore();
    const job = await done;
    expect(job.state).toBe("done");
    expect(job.interrupted).toBeUndefined();
    expect(fs.readdirSync(workDir).sort()).toEqual(["RC.MOV", "RC_ffp.MOV", "other.encoding.MOV"]);
  });

  it("실패한 작업은 남기고, 옮겨진 원본은 실패로 알린다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const first = openQueue();
    first.restore();
    const gone = makeJob(path.join(workDir, "RD.MOV"), "_ffp");
    const failed = waitForFinal(first, gone.id!);
    first.enqueue(gone);
    await failed;
    first.pause();
    const moved = writeInput("RE.MOV");
    const next = makeJob(moved, "_ffp");
    first.enqueue(next);
    await first.shutdown(1000);
    fs.renameSync(moved, path.join(workDir, "renamed.MOV"));

    const second = openQueue();
    const result = waitForFinal(second, next.id!);
    second.restore();
    // 일시정지한 채로 껐으므로 다시 시작해야 이어서 한다.
    expect(second.isPaused()).toBe(true);
    second.resume();
    expect(second.listJobs()[0]).toMatchObject({ id: gone.id, state: "failed" });
    expect((await result).error).toContain("찾을 수 없습니다");
  });

  it("지우거나 취소한 작업은 되살리지 않는다", async () => {
    const first = openQueue();
    first.restore();
    first.pause();
    const jobs = ["RF.MOV", "RG.MOV", "RH.MOV"].map((name) => makeJob(writeInput(name), "_ffp"));
    jobs.forEach((j) => first.enqueue(j));
    first.deleteJob(jobs[0]!.id!);
    first.cancel(jobs[1]!.id!);
    await first.shutdown(1000);
    const second = openQueue();
    second.pause();
    second.restore();
    expect(summary(second)).toEqual([["RH.MOV", "queued", false]]);
  });

  it("되살리기 전에는 저장된 목록을 덮어쓰지 않는다", async () => {
    const store = new QueueStore(logsDir);
    const partial = makeJob(writeInput("RI.MOV"), "_ffp");
    const stored: StoredJob = {
      id: partial.id!,
      inputPath: partial.inputPath!,
      encodeOptions: partial.encodeOptions!,
      createdAt: 1,
      state: "queued"
    };
    store.save({ jobs: [stored], paused: false });
    await openQueue().shutdown(100);
    expect(store.load().jobs).toHaveLength(1);
  });
});

describe("JobQueue 일시정지 알림·재시도", () => {
  const writeInput = (name: string) => {
    const input = path.join(workDir, name);
    fs.writeFileSync(input, ORIGINAL);
    return input;
  };

  it("일시정지가 바뀔 때만 알린다", () => {
    const queue = newQueue();
    const events: boolean[] = [];
    queue.on("paused", (paused) => events.push(paused));
    queue.resume();
    queue.pause();
    queue.pause();
    expect(queue.isPaused()).toBe(true);
    queue.resume();
    expect(events).toEqual([true, false]);
  });

  it("실패한 작업을 다시 넣으면 대기 목록 끝에서 새로 시작한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const queue = newQueue();
    const missing = path.join(workDir, "TA.MOV");
    const partial = makeJob(missing, "_ffp");
    const failed = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    expect((await failed).state).toBe("failed");

    queue.pause();
    const other = makeJob(writeInput("TB.MOV"), "_ffp");
    queue.enqueue(other);
    writeInput("TA.MOV");
    expect(queue.retry(partial.id!)).toBe(true);
    const [first, second] = queue.listJobs();
    expect(first?.id).toBe(other.id);
    expect(second).toMatchObject({ id: partial.id, state: "queued", progress: { percent: 0 } });
    expect(second?.error).toBeUndefined();

    const done = waitForFinal(queue, partial.id!);
    queue.resume();
    expect((await done).result?.kind).toBe("encoded");
  });

  it("취소한 작업도 다시 할 수 있고, 지난 결과는 지운다", async () => {
    process.env.FFMPEG_SLEEP = "30";
    const queue = newQueue();
    const partial = makeJob(writeInput("TC.MOV"), "_ffp");
    const running = waitForState(queue, partial.id!, "running");
    const canceled = waitForFinal(queue, partial.id!);
    queue.enqueue(partial);
    await running;
    queue.cancel(partial.id!);
    expect((await canceled).plan).toBeDefined();
    await new Promise((r) => setTimeout(r, 0));

    delete process.env.FFMPEG_SLEEP;
    const done = waitForFinal(queue, partial.id!);
    queue.pause();
    queue.retry(partial.id!);
    expect(queue.listJobs()[0]?.plan).toBeUndefined();
    queue.resume();
    expect((await done).state).toBe("done");
  });

  it("끝난 작업과 모르는 작업은 다시 넣지 않는다", async () => {
    const queue = newQueue();
    const job = await runOne(queue, writeInput("TD.MOV"));
    expect(queue.retry(job.id)).toBe(true);
    expect(queue.listJobs()[0]?.state).toBe("done");
    expect(queue.retry("unknown")).toBe(false);
  });
});

describe("JobQueue 중복 확인", () => {
  it("기다리거나 인코딩하는 원본만 돌려주고, 취소하거나 끝난 원본은 뺀다", async () => {
    const paths = ["A.MOV", "B.MOV", "C.MOV"].map((name) => path.join(workDir, name));
    paths.forEach((p) => fs.writeFileSync(p, ORIGINAL));
    const queue = newQueue();
    queue.pause();
    const jobs = paths.map((p) => makeJob(p, "_ffp"));
    jobs.forEach((j) => queue.enqueue(j));
    queue.cancel(jobs[1].id!);
    expect(queue.pendingInputs()).toEqual(new Set([paths[0], paths[2]].map((p) => pathKey(p))));

    const last = waitForFinal(queue, jobs[2].id!);
    queue.resume();
    expect((await last).state).toBe("done");
    expect(queue.pendingInputs().size).toBe(0);
  });
});

describe("JobQueue 시간 기록", () => {
  it("넣을 때 원본 크기를 읽고, 끝나면 걸린 시간을 남긴다. 다시 시도하면 지운다", async () => {
    const input = path.join(workDir, "T.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const queue = newQueue();
    queue.pause();
    const partial = makeJob(input, "_ffp");
    queue.enqueue(partial);
    expect(queue.listJobs()[0].inputBytes).toBe(ORIGINAL.length);

    const done = waitForFinal(queue, partial.id!);
    queue.resume();
    const job = await done;
    expect(job.startedAt).toBeGreaterThan(0);
    expect(job.elapsedMs).toBeGreaterThanOrEqual(0);

    // 파일이 없으면 크기를 비워 두고, 시작할 때 실패로 알린다.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const missing = makeJob(path.join(workDir, "missing.MOV"), "_ffp");
    const failed = waitForFinal(queue, missing.id!);
    queue.enqueue(missing);
    expect((await failed).inputBytes).toBeUndefined();
    queue.pause();
    queue.retry(missing.id!);
    expect(queue.listJobs().find((j) => j.id === missing.id)?.startedAt).toBeUndefined();
  });
});

describe("JobQueue 파일 위치", () => {
  it("결과물이 있으면 결과물, 없으면 원본, 둘 다 없으면 null을 돌려준다", async () => {
    const input = path.join(workDir, "R.MOV");
    fs.writeFileSync(input, ORIGINAL);
    const queue = newQueue();
    queue.pause();
    const partial = makeJob(input, "_ffp");
    queue.enqueue(partial);
    expect(queue.fileToReveal(partial.id!)).toBe(input);

    const done = waitForFinal(queue, partial.id!);
    queue.resume();
    const { outputPath } = await done;
    expect(queue.fileToReveal(partial.id!)).toBe(outputPath);
    fs.rmSync(outputPath);
    expect(queue.fileToReveal(partial.id!)).toBe(input);
    fs.rmSync(input);
    expect(queue.fileToReveal(partial.id!)).toBeNull();
    expect(queue.fileToReveal("unknown")).toBeNull();
  });
});
