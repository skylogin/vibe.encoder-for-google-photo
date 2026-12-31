import { describe, expect, it } from "vitest";
import type { MediaInfo, VideoInfo } from "./mediaProbe.js";
import { bitsPerPixel, classifySource, describeSource, isHdr } from "./sourceClassifier.js";

const X265 = { crf: 24, encoder: "libx265" } as const;
/** 100x100 10fps라서 비트레이트 100,000이 bpp 1이다. */
const media = (video: Partial<VideoInfo>, transfer?: string): MediaInfo => ({
  color: { transfer },
  video: { codec: "h264", width: 100, height: 100, fps: 10, dolbyVision: false, ...video }
});

describe("classifySource", () => {
  it("bpp 0.3부터 시험 없이 인코딩한다", () => {
    expect(classifySource(media({ bitrate: 30_000 }), X265).kind).toBe("direct");
    expect(classifySource(media({ bitrate: 29_900 }), X265).kind).toBe("sample");
  });

  it("HEVC는 1.5를 곱해 H.264와 맞춘다", () => {
    expect(bitsPerPixel(media({ codec: "hevc", bitrate: 10_000 }))).toBeCloseTo(0.15);
  });

  it("비트레이트나 fps를 모르면 시험한다", () => {
    expect(classifySource(media({}), X265)).toEqual({ kind: "sample", bpp: undefined });
    expect(classifySource(media({ bitrate: 90_000, fps: undefined }), X265).kind).toBe("sample");
    expect(classifySource({ color: {} }, X265).kind).toBe("sample");
  });

  it("기준을 재지 않은 조건에서는 비트레이트가 높아도 시험한다", () => {
    const high = media({ bitrate: 90_000 });
    expect(classifySource(high, { crf: 18, encoder: "libx265" }).kind).toBe("sample");
    expect(classifySource(high, { crf: 24, encoder: "hevc_videotoolbox" }).kind).toBe("sample");
    expect(classifySource(media({ codec: "av1", bitrate: 90_000 }), X265).kind).toBe("sample");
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
      media({ codec: "hevc", width: 3840, height: 2160, fps: 29.97, bitrate: 22_700_000 }, "arib-std-b67"),
      0.137
    );
    expect(line).toBe("hevc 3840x2160 29.97fps 22.7Mbps bpp=0.137 HLG");
    expect(describeSource({ color: {} }, undefined)).toBe(
      "코덱 모름 해상도 모름 fps 모름 비트레이트 모름 bpp=- SDR"
    );
  });
});
