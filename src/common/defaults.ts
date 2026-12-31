import type { EncodeOptions, ToolPaths } from "./types.js";

/** x265 기본 세부 옵션. */
export const DEFAULT_X265_PARAMS =
  "bframes=8:ref=6:rc-lookahead=60:aq-mode=3:aq-strength=1.2:psy-rd=2.0:psy-rdoq=1.0:rd=4.0";

/** VideoToolbox 품질 기본값(1~100, 높을수록 고화질). */
export const DEFAULT_VT_QUALITY = 65;

/** 자동 모드에서 이만큼(%)은 작아져야 인코딩한다. 다시 인코딩하면 화질이 조금은 떨어진다. */
export const DEFAULT_MIN_SAVING_PERCENT = 20;

/** 최소 절약 비율로 고를 수 있는 범위(%). 5보다 작으면 결과물 한도(원본의 95%)와 어긋난다. */
export const MIN_SAVING_RANGE = { min: 5, max: 80 } as const;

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
  vtQuality: DEFAULT_VT_QUALITY,
  mode: "auto",
  minSavingPercent: DEFAULT_MIN_SAVING_PERCENT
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
