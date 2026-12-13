export type JobState =
  | "queued"
  | "running"
  | "postprocess"
  | "verifying"
  | "done"
  | "failed"
  | "paused"
  | "canceled"
  | "canceling";

export interface Job {
  id: string;
  inputPath: string;
  outputPath: string;
  createdAt: number;
  updatedAt: number;
  state: JobState;
  error?: string;
  preset?: EncoderPreset;
  encodeOptions?: EncodeOptions;
  progress?: ProgressSnapshot;
  logs?: string[];
  logPath?: string;
  /** 작업은 끝났지만 확인이 필요한 점(메타 누락, 결과물이 더 큼 등). */
  warnings?: string[];
}

export interface EncoderPreset {
  name: string;
  crf: number;
  preset: string;
  tune?: string;
  threads?: number;
  extraX265Params?: string;
}

export type VideoEncoder = "libx265" | "hevc_videotoolbox";

export interface EncodeOptions {
  crf: number;
  preset: string;
  threads: number;
  nice: number;
  x265Params: string;
  tagHvc1: boolean;
  copyMetadata: boolean;
  copyTimestamps: boolean;
  outputPostfix: string;
  runCaffeinate: boolean;
  /** 없으면 libx265. */
  encoder?: VideoEncoder;
  /** hevc_videotoolbox 품질(1~100). */
  vtQuality?: number;
}

export interface ProgressSnapshot {
  percent: number;
  outTimeMs: number;
  fps?: number;
  bitrateKbps?: number;
  sizeBytes?: number;
  etaMs?: number;
  speed?: number;
}

export interface ToolPaths {
  ffmpeg: string;
  ffprobe: string;
  exiftool: string;
}
