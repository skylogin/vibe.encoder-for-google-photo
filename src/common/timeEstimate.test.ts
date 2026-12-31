import { describe, expect, it } from "vitest";
import type { Job } from "./types.js";
import { estimateRemainingMs, formatDuration } from "./timeEstimate.js";

const NOW = 1_000_000;
type Timed = Pick<Job, "state" | "inputBytes" | "startedAt" | "elapsedMs" | "progress">;
const queued = (inputBytes?: number): Timed => ({ state: "queued", inputBytes });
const done = (inputBytes: number, elapsedMs: number): Timed => ({ state: "done", inputBytes, elapsedMs });
const running = (inputBytes: number, elapsed: number, etaMs?: number): Timed => ({
  state: "running",
  inputBytes,
  startedAt: NOW - elapsed,
  progress: { percent: 0, outTimeMs: 0, etaMs }
});

describe("formatDuration", () => {
  it("크기에 맞는 단위를 고른다", () => {
    expect(formatDuration(-5)).toBe("0초");
    expect(formatDuration(45_000)).toBe("45초");
    expect(formatDuration(12 * 60_000)).toBe("12분");
    expect(formatDuration(59.7 * 60_000)).toBe("1시간");
    expect(formatDuration(185 * 60_000)).toBe("3시간 5분");
  });
});

describe("estimateRemainingMs", () => {
  it("지금 영상의 속도로 대기 중인 영상의 시간을 어림한다", () => {
    // 100byte에 60초 + 40초 = 100초. 대기 200byte는 200초다.
    expect(estimateRemainingMs([running(100, 60_000, 40_000), queued(200)], NOW)).toBe(240_000);
  });

  it("끝난 영상의 속도를 함께 쓰고, 분석 중인 영상은 지난 시간을 뺀다", () => {
    const analyzing: Timed = { state: "analyzing", inputBytes: 100, startedAt: NOW - 10_000 };
    expect(estimateRemainingMs([done(100, 50_000), analyzing, queued(100)], NOW)).toBe(90_000);
  });

  it("함께 돌리면 나누되, 가장 오래 남은 영상보다 짧지 않다", () => {
    const two = [running(100, 50_000, 50_000), running(100, 50_000, 50_000)];
    expect(estimateRemainingMs([...two, queued(100)], NOW)).toBe(100_000);
    expect(estimateRemainingMs([running(100, 0, 100_000), running(100, 90_000, 10_000)], NOW)).toBe(100_000);
  });

  it("기준이 없으면 null이고, 크기를 모르는 파일은 세지 않는다", () => {
    expect(estimateRemainingMs([queued(100)], NOW)).toBeNull();
    expect(estimateRemainingMs([running(100, 1000), queued(100)], NOW)).toBeNull();
    expect(estimateRemainingMs([done(100, 1000), queued()], NOW)).toBe(0);
  });
});
