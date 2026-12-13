import type { EncodeOptions, ToolPaths } from "./types.js";

/** x265 기본 세부 옵션. */
export const DEFAULT_X265_PARAMS =
  "bframes=8:ref=6:rc-lookahead=60:aq-mode=3:aq-strength=1.2:psy-rd=2.0:psy-rdoq=1.0:rd=4.0";

/** VideoToolbox 품질 기본값(1~100, 높을수록 고화질). */
export const DEFAULT_VT_QUALITY = 65;

/**
 * 인코딩 기본값. renderer와 main이 이 값 하나만 쓴다.
 * 속도 관련 값(threads 2, nice 15, veryslow)은 의도된 기본값이라 유지한다.
 */
export const DEFAULT_ENCODE_OPTIONS: Readonly<EncodeOptions> = Object.freeze({
  crf: 24,
  preset: "veryslow",
  threads: 2,
  nice: 15,
  x265Params: DEFAULT_X265_PARAMS,
  tagHvc1: true,
  copyMetadata: true,
  copyTimestamps: true,
  outputPostfix: "_ffp",
  runCaffeinate: true,
  encoder: "libx265",
  vtQuality: DEFAULT_VT_QUALITY
});

export const DEFAULT_TOOL_PATHS: Readonly<ToolPaths> = Object.freeze({
  ffmpeg: "ffmpeg",
  ffprobe: "ffprobe",
  exiftool: "exiftool"
});

export const X265_PRESETS = [
  "ultrafast",
  "superfast",
  "veryfast",
  "faster",
  "fast",
  "medium",
  "slow",
  "slower",
  "veryslow"
] as const;
