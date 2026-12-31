import type { EncodeOptions, Job, VideoEncoder } from "../../common/types.js";
import type { ColorInfo, StreamSelection } from "./mediaProbe.js";
import type { SampleSegment } from "./sizePredictor.js";
import { DEFAULT_VT_QUALITY } from "../../common/defaults.js";

export interface FfmpegArgDefaults {
  crf: number;
  preset: string;
}

export { DEFAULT_VT_QUALITY };

/**
 * 영상 코덱 인자를 만든다.
 * - libx265: 소프트웨어 인코더. crf·preset을 쓴다. 기본값이다.
 * - hevc_videotoolbox: macOS 하드웨어 인코더. 훨씬 빠르지만 같은 크기에서 화질이 낮다.
 *   -q:v 품질 모드는 Apple Silicon에서만 동작한다.
 */
export const buildVideoCodecArgs = (
  encoder: VideoEncoder,
  o: { preset: string; crf: number; vtQuality?: number }
): string[] => {
  if (encoder === "hevc_videotoolbox") {
    return [
      "-c:v",
      "hevc_videotoolbox",
      "-q:v",
      String(o.vtQuality ?? DEFAULT_VT_QUALITY),
      "-profile:v",
      "main10",
      "-pix_fmt",
      "p010le"
    ];
  }
  return ["-c:v", "libx265", "-preset", o.preset, "-crf", String(o.crf), "-pix_fmt", "yuv420p10le"];
};

export interface FfmpegArgExtras {
  /** 실제로 쓸 파일 경로(임시 파일). 없으면 job.outputPath를 쓴다. */
  outputPath?: string;
  /** ffprobe로 읽은 원본 색 정보. */
  color?: ColorInfo;
  /** 담을 스트림. 없으면 데이터 스트림만 빼고 전부 담는다. */
  streams?: StreamSelection;
  /** 앞부분만 인코딩할 길이(초). 없으면 전체다. */
  seconds?: number;
}

/** -map 인자를 만든다. */
export const buildMapArgs = (streams: StreamSelection | undefined): string[] =>
  streams
    ? ["-map", `0:${streams.video}`, ...streams.audio.flatMap((i) => ["-map", `0:${i}`])]
    : ["-map", "0", "-map", "-0:d"];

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
  const opts = job.encodeOptions;
  const preset = opts?.preset ?? defaults.preset;
  const crf = opts?.crf ?? defaults.crf;
  const threads = opts?.threads;
  const x265Params = opts?.x265Params;
  const tagHvc1 = opts?.tagHvc1 ?? true;
  const encoder = opts?.encoder ?? "libx265";

  const args = [
    "-hide_banner",
    // 진행 정보는 -progress로만 받는다. stderr 통계 줄을 끄면 같은 이벤트가 두 번 오지 않는다.
    "-nostats",
    "-y",
    "-progress",
    "pipe:1",
    ...(extras.seconds ? ["-t", String(extras.seconds)] : []),
    "-i",
    job.inputPath,
    ...buildMapArgs(extras.streams),
    ...buildVideoCodecArgs(encoder, { preset, crf, vtQuality: opts?.vtQuality }),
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

  // 0은 "자동"이다. ffmpeg가 스레드 수를 고른다.
  if (threads) {
    args.push("-threads", String(threads));
  }

  if (encoder === "libx265" && x265Params) {
    args.push("-x265-params", x265Params);
  }

  args.push(extras.outputPath ?? job.outputPath);
  return args;
};

/**
 * 시험 인코딩 인자를 만든다. 영상만 인코딩하고 파일은 만들지 않는다.
 * framecrc는 프레임마다 크기를 한 줄씩 출력하므로 지울 임시 파일이 없다.
 */
export const buildSampleArgs = (
  inputPath: string,
  options: EncodeOptions,
  extras: { segment?: SampleSegment; color?: ColorInfo; videoIndex?: number }
): string[] => {
  const { segment } = extras;
  const encoder = options.encoder ?? "libx265";
  return [
    "-hide_banner",
    "-nostats",
    "-v",
    "error",
    // 입력 앞에 두면 그 위치로 바로 이동한다. 앞부분을 모두 읽지 않는다.
    ...(segment ? ["-ss", String(segment.start), "-t", String(segment.length)] : []),
    "-i",
    inputPath,
    "-map",
    extras.videoIndex === undefined ? "0:v:0" : `0:${extras.videoIndex}`,
    ...buildVideoCodecArgs(encoder, options),
    ...buildColorArgs(extras.color),
    ...(options.threads ? ["-threads", String(options.threads)] : []),
    ...(encoder === "libx265" && options.x265Params ? ["-x265-params", options.x265Params] : []),
    "-f",
    "framecrc",
    "pipe:1"
  ];
};

/** framecrc 출력에서 프레임 크기(byte)를 읽는다. 줄 형식: 스트림, dts, pts, 길이, 크기, 해시 */
export const parseFrameSizes = (output: string): number[] =>
  output
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => Number(line.split(",")[4]))
    .filter((size) => Number.isFinite(size) && size > 0);

/**
 * nice 값이 있으면 nice로 ffmpeg를 감싼다.
 * Windows에는 nice가 없으므로 ffmpeg를 바로 실행한다.
 */
export const buildSpawnCommand = (
  ffmpegPath: string,
  args: string[],
  nice: number | undefined,
  platform: NodeJS.Platform = process.platform
): { command: string; commandArgs: string[] } =>
  nice !== undefined && platform !== "win32"
    ? { command: "nice", commandArgs: ["-n", String(nice), ffmpegPath, ...args] }
    : { command: ffmpegPath, commandArgs: args };
