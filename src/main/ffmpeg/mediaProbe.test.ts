import { describe, expect, it } from "vitest";
import { ffprobePathFor, parseProbeOutput, selectStreams } from "./mediaProbe.js";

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

describe("selectStreams", () => {
  it("아이폰처럼 모르는 오디오(APAC)와 데이터 트랙이 있으면 영상 1개와 아는 오디오만 고른다", () => {
    const selection = selectStreams([
      { index: 0, codec_type: "video", codec_name: "hevc" },
      { index: 1, codec_type: "audio", codec_name: "aac" },
      { index: 2, codec_type: "audio", codec_tag_string: "apac" },
      { index: 3, codec_type: "data", codec_tag_string: "mebx" },
      { index: 4, codec_type: "data", codec_tag_string: "tmcd" }
    ]);
    expect(selection).toEqual({
      video: 0,
      audio: [1],
      skipped: ["#2 audio apac (ffmpeg가 모르는 오디오 코덱)"]
    });
  });

  it("표지 그림은 영상으로 고르지 않고, 추가 영상은 제외로 남긴다", () => {
    const selection = selectStreams([
      { index: 0, codec_type: "video", codec_name: "mjpeg", disposition: { attached_pic: 1 } },
      { index: 1, codec_type: "video", codec_name: "hevc" },
      { index: 2, codec_type: "video", codec_name: "hevc" }
    ]);
    expect(selection?.video).toBe(1);
    expect(selection?.skipped).toEqual(["#0 video mjpeg (영상 1개와 오디오만 담음)", "#2 video hevc (영상 1개와 오디오만 담음)"]);
  });

  it("스트림 index가 없으면 고르지 않는다(예전처럼 전체를 담는다)", () => {
    expect(selectStreams([{ codec_type: "video" }])).toBeUndefined();
    expect(selectStreams(undefined)).toBeUndefined();
  });
});
