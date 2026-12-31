export type JobState =
  | "queued"
  | "running"
  | "postprocess"
  | "verifying"
  | "done"
  | "failed"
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
  encodeOptions?: EncodeOptions;
  progress?: ProgressSnapshot;
  logs?: string[];
  logPath?: string;
  /** 작업은 끝났지만 확인이 필요한 점(메타 누락 등). */
  warnings?: string[];
  /** 끝난 작업의 결과. done일 때만 있다. */
  result?: JobResult;
}

/**
 * - encoded: 새 파일을 만들었다.
 * - kept-original: 충분히 작아지지 않아 새 파일 없이 원본을 유지했다. outputPath는 빈 값이다.
 */
export type JobResult =
  | { kind: "encoded"; inputBytes: number; outputBytes: number }
  | { kind: "kept-original"; inputBytes: number };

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
