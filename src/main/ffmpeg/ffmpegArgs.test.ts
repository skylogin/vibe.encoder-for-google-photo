import { describe, expect, it } from "vitest";
import type { Job } from "../../common/types.js";
import { buildFfmpegArgs, buildSpawnCommand } from "./ffmpegArgs.js";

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

describe("buildSpawnCommand", () => {
  it("nice 값이 있으면 nice로 감싼다", () => {
    expect(buildSpawnCommand("ffmpeg", ["-i", "a"], 15)).toEqual({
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
});
