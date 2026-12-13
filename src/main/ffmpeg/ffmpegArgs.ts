import type { Job } from "../../common/types.js";
import type { ColorInfo } from "./mediaProbe.js";

export interface FfmpegArgDefaults {
  crf: number;
  preset: string;
}

export interface FfmpegArgExtras {
  /** 실제로 쓸 파일 경로(임시 파일). 없으면 job.outputPath를 쓴다. */
  outputPath?: string;
  /** ffprobe로 읽은 원본 색 정보. */
  color?: ColorInfo;
}

/**
 * 원본 색 정보를 그대로 출력에 기록하는 인자를 만든다.
 * 아이폰 HDR(HLG)은 arib-std-b67, HDR10은 smpte2084, SDR은 보통 bt709다.
 * 원본에 값이 없으면 그 항목은 넣지 않는다.
 */
export const buildColorArgs = (color: ColorInfo | undefined): string[] => {
  const args: string[] = [];
  if (color?.primaries) args.push("-color_primaries", color.primaries);
  if (color?.transfer) args.push("-color_trc", color.transfer);
  if (color?.space) args.push("-colorspace", color.space);
  return args;
};

/**
 * job 옵션으로 ffmpeg 인자 배열을 만든다.
 * 셸을 거치지 않으므로 값은 그대로 한 개의 인자로 들어간다.
 */
export const buildFfmpegArgs = (
  job: Job,
  defaults: FfmpegArgDefaults,
  extras: FfmpegArgExtras = {}
): string[] => {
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
    ...buildColorArgs(extras.color),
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

  args.push(extras.outputPath ?? job.outputPath);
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
