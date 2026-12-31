import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { isOwnTempPath, parseStoredQueue, QueueStore, type StoredJob } from "./queueStore.js";

const input = path.resolve("/videos/IMG_1.MOV");
const temp = path.resolve("/videos/IMG_1_ffp.encoding.MOV");
const stored = (overrides: Partial<StoredJob> = {}): StoredJob => ({
  id: "job-1",
  inputPath: input,
  encodeOptions: { ...DEFAULT_ENCODE_OPTIONS },
  createdAt: 1,
  state: "queued",
  ...overrides
});

describe("isOwnTempPath", () => {
  it("원본 옆의 .encoding 파일만 받는다", () => {
    expect(isOwnTempPath(temp, input)).toBe(true);
    expect(isOwnTempPath(path.resolve("/videos/IMG_1_ffp.encoding"), input)).toBe(true);
    expect(isOwnTempPath(path.resolve("/videos/IMG_1_ffp.MOV"), input)).toBe(false);
    expect(isOwnTempPath(path.resolve("/other/a.encoding.MOV"), input)).toBe(false);
    expect(isOwnTempPath("a.encoding.MOV", input)).toBe(false);
    expect(isOwnTempPath(undefined, input)).toBe(false);
    // 원본 이름이 .encoding으로 끝나도 원본은 지우지 않는다.
    expect(isOwnTempPath(temp, temp)).toBe(false);
  });
});

describe("parseStoredQueue", () => {
  it("잘못된 작업은 버리고 나머지는 살린다", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { jobs } = parseStoredQueue({
      jobs: [
        stored(),
        stored(),
        { ...stored({ id: "job-2" }), inputPath: "relative.mov" },
        "x",
        { ...stored({ id: "job-3" }), state: "running", tempPath: "/etc/passwd", encodeOptions: { crf: 99 } }
      ]
    });
    expect(jobs.map((j) => j.id)).toEqual(["job-1", "job-3"]);
    expect(jobs[1]).toMatchObject({ state: "queued", encodeOptions: { crf: DEFAULT_ENCODE_OPTIONS.crf } });
    expect(jobs[1]?.tempPath).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("형식이 다르면 빈 목록이다", () => {
    const empty = { jobs: [], paused: false };
    expect(parseStoredQueue(null)).toEqual(empty);
    expect(parseStoredQueue({ jobs: "x" })).toEqual(empty);
    // 일시정지 값이 없는 예전 파일도 읽는다.
    expect(parseStoredQueue({ jobs: [] })).toEqual(empty);
  });
});

describe("QueueStore", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "enc-store-"));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("저장한 목록을 그대로 읽는다", () => {
    const store = new QueueStore(dir);
    expect(store.load()).toEqual({ jobs: [], paused: false });
    const jobs = [stored({ interrupted: true, tempPath: temp }), stored({ id: "job-2", state: "failed", error: "E" })];
    store.save({ jobs, paused: true });
    expect(new QueueStore(dir).load()).toEqual({ jobs, paused: true });
    expect(fs.readdirSync(dir)).toEqual(["queue.json"]);
  });

  it("깨진 파일은 이름을 바꿔 남기고 빈 목록으로 시작한다", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fs.writeFileSync(path.join(dir, "queue.json"), "{broken");
    expect(new QueueStore(dir).load()).toEqual({ jobs: [], paused: false });
    expect(fs.readFileSync(path.join(dir, "queue.json.broken"), "utf8")).toBe("{broken");
  });
});
