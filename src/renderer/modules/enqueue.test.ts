import { describe, expect, it } from "vitest";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { createQueuedJobs } from "./enqueue.js";

describe("createQueuedJobs", () => {
  it("경로마다 대기 작업을 만들고 이름·예상 경로를 채운다", () => {
    const options = { ...DEFAULT_ENCODE_OPTIONS, outputPostfix: "_ffp" };
    const jobs = createQueuedJobs(["/v/IMG_1.MOV", "C:\\v\\IMG_2.mp4"], options, { "/v/IMG_1.MOV": 7 }, 10);
    expect(jobs.map((j) => [j.displayName, j.state, j.createdAt])).toEqual([
      ["IMG_1.MOV", "queued", 10],
      ["IMG_2.mp4", "queued", 10]
    ]);
    expect(jobs.map((j) => j.inputBytes)).toEqual([7, undefined]);
    expect(jobs[0].outputPath).toContain("IMG_1_ffp");
    expect(new Set(jobs.map((j) => j.id)).size).toBe(2);
    expect(jobs[0].encodeOptions).not.toBe(options);
  });
});
