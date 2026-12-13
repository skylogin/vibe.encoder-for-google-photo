import type { Job, VideoEncoder } from "../../common/types.js";
import type { ColorInfo, StreamSelection } from "./mediaProbe.js";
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
  const preset = opts?.preset ?? job.preset?.preset ?? defaults.preset;
  const crf = opts?.crf ?? job.preset?.crf ?? defaults.crf;
  const threads = opts?.threads ?? job.preset?.threads;
  const x265Params = opts?.x265Params ?? job.preset?.extraX265Params;
  const tagHvc1 = opts?.tagHvc1 ?? true;
  const encoder = opts?.encoder ?? "libx265";

  const args = [
    "-hide_banner",
    // 진행 정보는 -progress로만 받는다. stderr 통계 줄을 끄면 같은 이벤트가 두 번 오지 않는다.
    "-nostats",
    "-y",
    "-progress",
    "pipe:1",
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
