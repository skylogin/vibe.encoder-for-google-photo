import { describe, expect, it } from "vitest";
import { estimateVideoBytes, samplePresetFor, sampleSegments } from "./sizePredictor.js";

describe("sampleSegments", () => {
  it("15초 이하는 전체를 시험한다", () => {
    expect(sampleSegments(15_000)).toBeUndefined();
    expect(sampleSegments(200)).toBeUndefined();
  });

  it("2초 구간 5개를 고르게 두고 영상 길이를 벗어나지 않는다", () => {
    for (const durationMs of [15_001, 60_000, 3_600_000]) {
      const segments = sampleSegments(durationMs) ?? [];
      expect(segments).toHaveLength(5);
      segments.forEach((s, i) => {
        const previous = segments[i - 1];
        expect(s.start).toBeGreaterThanOrEqual(previous ? previous.start + previous.length : 0);
        expect(s.start + s.length).toBeLessThanOrEqual(durationMs / 1000);
      });
    }
    expect(sampleSegments(60_000)?.map((s) => s.start)).toEqual([5, 17, 29, 41, 53]);
  });
});

describe("samplePresetFor", () => {
  it("medium보다 느린 preset만 medium으로 시험하고 보정한다", () => {
    expect(samplePresetFor({ encoder: "libx265", preset: "veryslow" })).toEqual({
      preset: "medium",
      factor: 1.15
    });
    expect(samplePresetFor({ encoder: "libx265", preset: "fast" })).toEqual({ preset: "fast", factor: 1 });
    expect(samplePresetFor({ encoder: "hevc_videotoolbox", preset: "veryslow" }).factor).toBe(1);
  });
});

describe("estimateVideoBytes", () => {
  it("전체를 시험했으면 더한 값에 보정값만 곱한다", () => {
    expect(
      estimateVideoBytes({ segments: undefined, packets: [[100, 10, 10]], durationMs: 1000, factor: 1.5 })
    ).toBe(180);
  });

  it("첫 프레임은 키프레임 간격마다 하나씩만 더한다", () => {
    // 10fps로 2초 시험, 전체 100초면 1000프레임이고 키프레임은 4개다.
    const packets = [[1000, ...Array<number>(19).fill(10)]];
    const input = { segments: [{ start: 0, length: 2 }], packets, durationMs: 100_000, factor: 1 };
    expect(estimateVideoBytes(input)).toBe(4 * 1000 + 996 * 10);
    expect(estimateVideoBytes({ ...input, x265Params: "ref=6:keyint=100" })).toBe(10 * 1000 + 990 * 10);
    // min-keyint를 keyint로 읽지 않는다.
    expect(estimateVideoBytes({ ...input, x265Params: "min-keyint=1" })).toBe(4 * 1000 + 996 * 10);
  });

  it("프레임이 없는 구간은 시간에서도 뺀다", () => {
    const segment = [10, ...Array<number>(19).fill(10)];
    const segments = [
      { start: 0, length: 2 },
      { start: 98, length: 2 }
    ];
    expect(
      estimateVideoBytes({ segments, packets: [segment, []], durationMs: 100_000, factor: 1 })
    ).toBe(10_000);
  });

  it("프레임이 하나도 없으면 오류를 던진다", () => {
    expect(() =>
      estimateVideoBytes({ segments: undefined, packets: [[]], durationMs: 1000, factor: 1 })
    ).toThrow();
  });
});
