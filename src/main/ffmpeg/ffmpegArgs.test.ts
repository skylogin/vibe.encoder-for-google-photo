import { describe, expect, it } from "vitest";
import type { Job } from "../../common/types.js";
import {
  buildColorArgs,
  buildFfmpegArgs,
  buildMapArgs,
  buildSampleArgs,
  buildSpawnCommand,
  parseFrameSizes
} from "./ffmpegArgs.js";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";

const baseJob = (overrides: Partial<Job> = {}): Job => ({
  id: "job-1",
  inputPath: "/in/IMG_0001.MOV",
  outputPath: "/in/IMG_0001_ffp.MOV",
  createdAt: 0,
  updatedAt: 0,
  state: "queued",
  ...overrides
});

const defaults = { crf: 24, preset: "veryslow" };

const valueAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

describe("buildFfmpegArgs", () => {
  it("입력은 -i 뒤에, 출력은 맨 끝에 둔다", () => {
    const args = buildFfmpegArgs(baseJob(), defaults);
    expect(valueAfter(args, "-i")).toBe("/in/IMG_0001.MOV");
    expect(args.at(-1)).toBe("/in/IMG_0001_ffp.MOV");
  });

  it("앞부분만 인코딩할 때는 길이를 입력 앞에 둔다", () => {
    const args = buildFfmpegArgs(baseJob(), defaults, { seconds: 0.5 });
    expect(args.join(" ")).toContain("-t 0.5 -i /in/IMG_0001.MOV");
    expect(buildFfmpegArgs(baseJob(), defaults)).not.toContain("-t");
  });

  it("옵션이 없으면 기본 crf·preset을 쓴다", () => {
    const args = buildFfmpegArgs(baseJob(), defaults);
    expect(valueAfter(args, "-crf")).toBe("24");
    expect(valueAfter(args, "-preset")).toBe("veryslow");
    expect(valueAfter(args, "-tag:v")).toBe("hvc1");
  });

  it("encodeOptions 값을 인자로 넘긴다", () => {
    const args = buildFfmpegArgs(
      baseJob({
        encodeOptions: {
          crf: 20,
          preset: "slow",
          threads: 4,
          nice: 10,
          x265Params: "bframes=8",
          tagHvc1: false,
          copyMetadata: true,
          copyTimestamps: true,
          outputPostfix: "_ffp",
          runCaffeinate: false
        }
      }),
      defaults
    );
    expect(valueAfter(args, "-crf")).toBe("20");
    expect(valueAfter(args, "-preset")).toBe("slow");
    expect(valueAfter(args, "-threads")).toBe("4");
    expect(valueAfter(args, "-x265-params")).toBe("bframes=8");
    expect(valueAfter(args, "-tag:v")).toBe("hevc");
  });

  it("오디오는 복사하고 메타데이터를 매핑한다", () => {
    const args = buildFfmpegArgs(baseJob(), defaults);
    expect(valueAfter(args, "-c:a")).toBe("copy");
    expect(valueAfter(args, "-map_metadata")).toBe("0");
  });
});

describe("인코더 선택", () => {
  const opts = {
    crf: 24,
    preset: "veryslow",
    threads: 2,
    nice: 15,
    x265Params: "bframes=8",
    tagHvc1: true,
    copyMetadata: true,
    copyTimestamps: true,
    outputPostfix: "_ffp",
    runCaffeinate: true
  };

  it("기본은 libx265이고 stderr 통계 줄을 끈다", () => {
    const args = buildFfmpegArgs(baseJob({ encodeOptions: opts }), defaults);
    expect(valueAfter(args, "-c:v")).toBe("libx265");
    expect(args).toContain("-nostats");
    expect(valueAfter(args, "-pix_fmt")).toBe("yuv420p10le");
  });

  it("VideoToolbox를 고르면 crf·preset·x265-params 대신 품질 값을 쓴다", () => {
    const args = buildFfmpegArgs(
      baseJob({ encodeOptions: { ...opts, encoder: "hevc_videotoolbox", vtQuality: 70 } }),
      defaults
    );
    expect(valueAfter(args, "-c:v")).toBe("hevc_videotoolbox");
    expect(valueAfter(args, "-q:v")).toBe("70");
    expect(valueAfter(args, "-pix_fmt")).toBe("p010le");
    expect(args).not.toContain("-crf");
    expect(args).not.toContain("-x265-params");
  });

  it("threads가 0이면 ffmpeg 자동 선택에 맡긴다", () => {
    const args = buildFfmpegArgs(baseJob({ encodeOptions: { ...opts, threads: 0 } }), defaults);
    expect(args).not.toContain("-threads");
  });
});

describe("색 정보", () => {
  it("아이폰 HLG 원본이면 HLG로 기록한다", () => {
    const args = buildFfmpegArgs(baseJob(), defaults, {
      color: { primaries: "bt2020", transfer: "arib-std-b67", space: "bt2020nc" }
    });
    expect(valueAfter(args, "-color_trc")).toBe("arib-std-b67");
    expect(valueAfter(args, "-color_primaries")).toBe("bt2020");
    expect(valueAfter(args, "-colorspace")).toBe("bt2020nc");
  });

  it("SDR 원본을 HDR(PQ)로 표시하지 않는다", () => {
    const args = buildFfmpegArgs(baseJob(), defaults, {
      color: { primaries: "bt709", transfer: "bt709", space: "bt709" }
    });
    expect(args).not.toContain("smpte2084");
    expect(valueAfter(args, "-color_trc")).toBe("bt709");
  });

  it("색 정보를 모르면 색 인자를 넣지 않는다", () => {
    expect(buildColorArgs(undefined)).toEqual([]);
    expect(buildColorArgs({ transfer: "smpte2084" })).toEqual(["-color_trc", "smpte2084"]);
    const args = buildFfmpegArgs(baseJob(), defaults);
    expect(args).not.toContain("-color_trc");
  });

  it("임시 출력 경로를 받으면 그 경로에 쓴다", () => {
    const args = buildFfmpegArgs(baseJob(), defaults, { outputPath: "/in/x.encoding.MOV" });
    expect(args.at(-1)).toBe("/in/x.encoding.MOV");
  });
});

describe("buildSpawnCommand", () => {
  it("nice 값이 있으면 nice로 감싼다", () => {
    expect(buildSpawnCommand("ffmpeg", ["-i", "a"], 15, "darwin")).toEqual({
      command: "nice",
      commandArgs: ["-n", "15", "ffmpeg", "-i", "a"]
    });
  });

  it("nice 값이 없으면 ffmpeg를 바로 실행한다", () => {
    expect(buildSpawnCommand("ffmpeg", ["-i", "a"], undefined)).toEqual({
      command: "ffmpeg",
      commandArgs: ["-i", "a"]
    });
  });

  it("Windows에서는 nice를 쓰지 않는다", () => {
    expect(buildSpawnCommand("ffmpeg.exe", ["-i", "a"], 15, "win32")).toEqual({
      command: "ffmpeg.exe",
      commandArgs: ["-i", "a"]
    });
  });
});

describe("buildMapArgs", () => {
  it("고른 스트림만 담는다", () => {
    expect(buildMapArgs({ video: 0, audio: [1, 3], skipped: [] })).toEqual([
      "-map",
      "0:0",
      "-map",
      "0:1",
      "-map",
      "0:3"
    ]);
  });

  it("스트림 정보가 없으면 데이터 스트림만 빼고 전부 담는다", () => {
    expect(buildMapArgs(undefined)).toEqual(["-map", "0", "-map", "-0:d"]);
  });
});

describe("buildSampleArgs", () => {
  it("구간만 인코딩하고 파일 대신 프레임 크기를 출력한다", () => {
    const args = buildSampleArgs("/in/a.MOV", DEFAULT_ENCODE_OPTIONS, {
      segment: { start: 5, length: 2 },
      videoIndex: 1,
      color: { transfer: "bt709" }
    });
    expect(args.join(" ")).toContain("-ss 5 -t 2 -i /in/a.MOV -map 0:1 -c:v libx265");
    expect(valueAfter(args, "-color_trc")).toBe("bt709");
    expect(valueAfter(args, "-x265-params")).toBe(DEFAULT_ENCODE_OPTIONS.x265Params);
    expect(args.slice(-3)).toEqual(["-f", "framecrc", "pipe:1"]);
  });

  it("구간이 없으면 전체를 시험하고, VideoToolbox에는 x265 값을 넣지 않는다", () => {
    const args = buildSampleArgs("/in/a.MOV", { ...DEFAULT_ENCODE_OPTIONS, encoder: "hevc_videotoolbox" }, {});
    expect(args).not.toContain("-ss");
    expect(args).not.toContain("-x265-params");
    expect(valueAfter(args, "-map")).toBe("0:v:0");
    expect(valueAfter(args, "-q:v")).toBe("65");
  });
});

describe("parseFrameSizes", () => {
  it("framecrc 줄에서 크기만 읽는다", () => {
    const output = "#software: Lavf60\n#tb 0: 1/15360\n0,  -1024,  0,  512,  12345, 0xabc\n0,  -512,  512,  512,  67, 0xdef, F=0x0\n";
    expect(parseFrameSizes(output)).toEqual([12345, 67]);
    expect(parseFrameSizes("")).toEqual([]);
  });
});
