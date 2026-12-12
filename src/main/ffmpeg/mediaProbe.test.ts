import { describe, expect, it } from "vitest";
import { ffprobePathFor, parseProbeOutput } from "./mediaProbe.js";

describe("ffprobePathFor", () => {
  it("파일 이름만 ffprobe로 바꾼다", () => {
    expect(ffprobePathFor("/opt/ffmpeg/bin/ffmpeg")).toBe("/opt/ffmpeg/bin/ffprobe");
  });

  it("PATH에서 찾는 이름은 그대로 이름만 쓴다", () => {
    expect(ffprobePathFor("ffmpeg")).toBe("ffprobe");
  });

  it("이름에 ffmpeg가 없으면 같은 폴더의 ffprobe를 쓴다", () => {
    expect(ffprobePathFor("/usr/local/bin/my-encoder")).toBe("/usr/local/bin/ffprobe");
  });
});

describe("parseProbeOutput", () => {
  it("아이폰 HLG 영상의 색 정보를 읽는다", () => {
    const info = parseProbeOutput(
      JSON.stringify({
        format: { duration: "12.345000" },
        streams: [
          {
            codec_type: "video",
            color_primaries: "bt2020",
            color_transfer: "arib-std-b67",
            color_space: "bt2020nc"
          }
        ]
      })
    );
    expect(info).toEqual({
      durationMs: 12_345,
      color: { primaries: "bt2020", transfer: "arib-std-b67", space: "bt2020nc" }
    });
  });

  it("unknown 값과 이상한 값은 버린다", () => {
    const info = parseProbeOutput(
      JSON.stringify({
        streams: [
          { codec_type: "video", color_primaries: "unknown", color_transfer: "x; rm -rf", color_space: "bt709" }
        ]
      })
    );
    expect(info.color).toEqual({ primaries: undefined, transfer: undefined, space: "bt709" });
    expect(info.durationMs).toBeUndefined();
  });

  it("JSON이 아니면 빈 정보를 돌려준다", () => {
    expect(parseProbeOutput("not json")).toEqual({ color: {} });
  });
});
