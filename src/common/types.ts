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
}

export interface EncoderPreset {
  name: string;
  crf: number;
  preset: string;
  tune?: string;
  threads?: number;
  extraX265Params?: string;
}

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

export interface MetadataDiff {
  tag: string;
  original?: string;
  encoded?: string;
  status: "match" | "mismatch" | "missing";
}

export interface ToolPaths {
  ffmpeg: string;
  ffprobe: string;
  exiftool: string;
}
