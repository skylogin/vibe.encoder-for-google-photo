import { describe, expect, it } from "vitest";
import { ffprobePathFor, parseFrameRate, parseProbeOutput, selectStreams } from "./mediaProbe.js";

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
    expect(info).toMatchObject({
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

  it("영상 특성과 담을 오디오의 크기를 읽는다", () => {
    const info = parseProbeOutput(
      JSON.stringify({
        format: { duration: "8.0" },
        streams: [
          {
            index: 0,
            codec_type: "video",
            codec_name: "hevc",
            width: 3840,
            height: 2160,
            pix_fmt: "yuv420p10le",
            avg_frame_rate: "30000/1001",
            r_frame_rate: "600/1",
            bit_rate: "22700000",
            side_data_list: [{ side_data_type: "DOVI configuration record" }]
          },
          { index: 1, codec_type: "audio", codec_name: "aac", bit_rate: "160000" },
          { index: 2, codec_type: "audio", codec_tag_string: "apac", bit_rate: "900000" }
        ]
      })
    );
    expect(info.video).toEqual({
      codec: "hevc",
      width: 3840,
      height: 2160,
      fps: 30000 / 1001,
      pixFmt: "yuv420p10le",
      bitrate: 22_700_000,
      dolbyVision: true
    });
    // 담지 않는 apac 트랙은 세지 않는다. 160kbit/s로 8초다.
    expect(info.audioBytes).toBe(160_000);
  });

  it("오디오 비트레이트를 모르면 크기를 비워 두고, 오디오가 없으면 0이다", () => {
    const video = { index: 0, codec_type: "video", codec_name: "h264" };
    const probe = (streams: unknown[]) =>
      parseProbeOutput(JSON.stringify({ format: { duration: "8.0" }, streams }));
    expect(probe([video, { index: 1, codec_type: "audio", codec_name: "aac" }]).audioBytes).toBeUndefined();
    expect(probe([video]).audioBytes).toBe(0);
  });

  it("JSON이 아니면 빈 정보를 돌려준다", () => {
    expect(parseProbeOutput("not json")).toEqual({ color: {} });
  });
});

describe("parseFrameRate", () => {
  it("분수를 숫자로 바꾸고 0/0은 모르는 값으로 본다", () => {
    expect(parseFrameRate("60/1")).toBe(60);
    expect(parseFrameRate("25")).toBe(25);
    expect(parseFrameRate("0/0")).toBeUndefined();
    expect(parseFrameRate(undefined)).toBeUndefined();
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
