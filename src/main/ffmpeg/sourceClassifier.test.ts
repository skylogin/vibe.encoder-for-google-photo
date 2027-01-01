import { describe, expect, it } from "vitest";
import type { MediaInfo, VideoInfo } from "./mediaProbe.js";
import { bitsPerPixel, describeSource, isHdr } from "./sourceClassifier.js";

/** 100x100 10fps라서 비트레이트 100,000이 bpp 1이다. */
const media = (video: Partial<VideoInfo>, transfer?: string): MediaInfo => ({
  color: { transfer },
  video: { codec: "h264", width: 100, height: 100, fps: 10, dolbyVision: false, ...video }
});

describe("bitsPerPixel", () => {
  it("HEVC는 1.5를 곱해 H.264와 맞춘다", () => {
    expect(bitsPerPixel(media({ bitrate: 10_000 }))).toBeCloseTo(0.1);
    expect(bitsPerPixel(media({ codec: "hevc", bitrate: 10_000 }))).toBeCloseTo(0.15);
  });

  it("비트레이트나 fps를 모르면 비워 둔다", () => {
    expect(bitsPerPixel(media({}))).toBeUndefined();
    expect(bitsPerPixel(media({ bitrate: 90_000, fps: undefined }))).toBeUndefined();
    expect(bitsPerPixel({ color: {} })).toBeUndefined();
  });
});

describe("isHdr", () => {
  it("HLG, HDR10, Dolby Vision을 HDR로 본다", () => {
    expect(isHdr(media({}, "arib-std-b67"))).toBe(true);
    expect(isHdr(media({}, "smpte2084"))).toBe(true);
    expect(isHdr(media({ dolbyVision: true }))).toBe(true);
    expect(isHdr(media({}, "bt709"))).toBe(false);
  });
});

describe("describeSource", () => {
  it("읽은 값과 모르는 값을 한 줄로 적는다", () => {
    const line = describeSource(
      media({ codec: "hevc", width: 3840, height: 2160, fps: 29.97, bitrate: 22_700_000 }, "arib-std-b67")
    );
    expect(line).toBe("hevc 3840x2160 29.97fps 22.7Mbps bpp=0.137 HLG");
    expect(describeSource({ color: {} })).toBe(
      "코덱 모름 해상도 모름 fps 모름 비트레이트 모름 bpp=- SDR"
    );
  });
});
