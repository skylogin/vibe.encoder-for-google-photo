import { describe, expect, it } from "vitest";
import type { JobResult } from "./types.js";
import { formatBytes, savingTextOf, totalSavingText } from "./savings.js";

const encoded = (inputBytes: number, outputBytes: number): { result: JobResult } => ({
  result: { kind: "encoded", inputBytes, outputBytes }
});
const kept: { result: JobResult } = { result: { kind: "kept-original", inputBytes: 5_000_000 } };

describe("formatBytes", () => {
  it("크기에 맞는 단위를 고른다", () => {
    expect(formatBytes(0)).toBe("0KB");
    expect(formatBytes(8_400)).toBe("8KB");
    expect(formatBytes(118_400_000)).toBe("118.4MB");
    expect(formatBytes(1_234_000_000)).toBe("1.23GB");
  });

  it("반올림해도 1000MB나 1000KB로 적지 않는다", () => {
    expect(formatBytes(999_960_000)).toBe("1.00GB");
    expect(formatBytes(999_960)).toBe("1.0MB");
  });
});

describe("savingTextOf", () => {
  it("원본과 결과물 크기, 줄어든 양을 적는다", () => {
    expect(savingTextOf(encoded(170_000_000, 118_400_000))).toBe("170.0MB → 118.4MB (51.6MB, 30% 절약)");
  });

  it("원본을 유지했거나 끝나지 않은 작업에는 없다", () => {
    expect(savingTextOf(kept)).toBeNull();
    expect(savingTextOf({})).toBeNull();
  });
});

describe("totalSavingText", () => {
  it("새로 인코딩한 영상만 더하고 원본 유지는 개수로 알린다", () => {
    const jobs = [encoded(100_000_000, 60_000_000), encoded(300_000_000, 140_000_000), kept, {}];
    expect(totalSavingText(jobs)).toBe("영상 2개에서 총 200.0MB 절약 (50%) · 원본 유지 1개");
    expect(totalSavingText(jobs.slice(0, 1))).toBe("영상 1개에서 총 40.0MB 절약 (40%)");
  });

  it("줄인 영상이 없으면 원본 유지만 알리고, 끝난 영상이 없으면 비운다", () => {
    expect(totalSavingText([kept])).toBe("원본 유지 1개");
    expect(totalSavingText([{}])).toBeNull();
  });
});
