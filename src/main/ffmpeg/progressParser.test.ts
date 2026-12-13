import { describe, expect, it } from "vitest";
import { parseProgressLine } from "./progressParser.js";

describe("parseProgressLine", () => {
  it("out_time을 밀리초로 바꾸고 길이로 진행률을 계산한다", () => {
    const p = parseProgressLine("out_time=00:00:30.000000", 60_000);
    expect(p?.outTimeMs).toBe(30_000);
    expect(p?.percent).toBe(50);
  });

  it("stderr 통계 줄의 time·bitrate·speed를 읽는다", () => {
    const p = parseProgressLine(
      "frame=  120 fps= 24 q=28.0 size=    1024kB time=00:01:00.00 bitrate= 139.8kbits/s speed=0.5x",
      120_000
    );
    expect(p?.outTimeMs).toBe(60_000);
    expect(p?.speed).toBe(0.5);
    expect(p?.percent).toBe(50);
  });

  it("시간 정보가 없는 줄은 무시한다", () => {
    expect(parseProgressLine("frame=10", 1000)).toBeNull();
    expect(parseProgressLine("no equals here", 1000)).toBeNull();
  });
});
