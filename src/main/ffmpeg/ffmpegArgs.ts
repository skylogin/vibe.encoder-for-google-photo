import type { Job } from "../../common/types.js";

export interface FfmpegArgDefaults {
  crf: number;
  preset: string;
}

/**
 * job 옵션으로 ffmpeg 인자 배열을 만든다.
 * 셸을 거치지 않으므로 값은 그대로 한 개의 인자로 들어간다.
 */
export const buildFfmpegArgs = (job: Job, defaults: FfmpegArgDefaults): string[] => {
  const preset = job.encodeOptions?.preset ?? job.preset?.preset ?? defaults.preset;
  const crf = job.encodeOptions?.crf ?? job.preset?.crf ?? defaults.crf;
  const threads = job.encodeOptions?.threads ?? job.preset?.threads;
  const x265Params = job.encodeOptions?.x265Params ?? job.preset?.extraX265Params;
  const tagHvc1 = job.encodeOptions?.tagHvc1 ?? true;

  const args = [
    "-hide_banner",
    "-y",
    "-progress",
    "pipe:1",
    "-i",
    job.inputPath,
    "-map",
    "0",
    "-map",
    "-0:d",
    "-c:v",
    "libx265",
    "-preset",
    preset,
    "-crf",
    String(crf),
    "-pix_fmt",
    "yuv420p10le",
    "-color_primaries",
    "bt2020",
    "-color_trc",
    "smpte2084",
    "-colorspace",
    "bt2020nc",
    "-tag:v",
    tagHvc1 ? "hvc1" : "hevc",
    "-c:a",
    "copy",
    "-map_metadata",
    "0",
    "-movflags",
    "use_metadata_tags"
  ];

  if (threads) {
    args.push("-threads", String(threads));
  }

  if (x265Params) {
    args.push("-x265-params", x265Params);
  }

  args.push(job.outputPath);
  return args;
};

/**
 * nice 값이 있으면 nice로 ffmpeg를 감싼다.
 */
export const buildSpawnCommand = (
  ffmpegPath: string,
  args: string[],
  nice: number | undefined
): { command: string; commandArgs: string[] } =>
  nice !== undefined
    ? { command: "nice", commandArgs: ["-n", String(nice), ffmpegPath, ...args] }
    : { command: ffmpegPath, commandArgs: args };
