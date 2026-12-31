export type JobState =
  | "queued"
  /** 원본을 읽고 짧게 시험해서 명령을 고르는 중. */
  | "analyzing"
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
  /** 원본 크기(byte). 목록에 넣을 때 읽는다. 남은 시간과 전체 진행률에 쓴다. */
  inputBytes?: number;
  /** 분석을 시작한 시각(ms). */
  startedAt?: number;
  /** 분석부터 끝날 때까지 걸린 시간(ms). done일 때만 있다. */
  elapsedMs?: number;
  progress?: ProgressSnapshot;
  logs?: string[];
  logPath?: string;
  /** 작업은 끝났지만 확인이 필요한 점(메타 누락 등). */
  warnings?: string[];
  /** 인코딩하던 중에 앱이 꺼져서 처음부터 다시 기다리는 작업. 시작하면 지운다. */
  interrupted?: boolean;
  /** 분석이 끝나면 생긴다. 고른 명령과 예상 크기. */
  plan?: EncodePlan;
  /** 끝난 작업의 결과. done일 때만 있다. */
  result?: JobResult;
}

/** 인코딩 명령 후보 하나. 사용자 옵션에서 바꿀 값만 담는다. */
export interface EncodeCandidate {
  /** 1부터 센다. 1은 지금 설정 그대로다. */
  order: number;
  /** 화면과 로그에 보일 이름. */
  label: string;
  /** encodeOptions에 덮어쓸 값. */
  overrides: Partial<Pick<EncodeOptions, "crf" | "x265Params" | "vtQuality">>;
}

export interface EncodePlan {
  action: "encode" | "keep";
  /** 이렇게 정한 이유. 화면과 로그에 그대로 보인다. */
  reason: string;
  /** action이 encode일 때 쓸 명령. */
  candidate?: EncodeCandidate;
  /** 시험 인코딩으로 계산한 결과물 크기(byte). 시험하지 않았으면 없다. */
  predictedBytes?: number;
}

/**
 * - encoded: 새 파일을 만들었다.
 * - kept-original: 충분히 작아지지 않아 새 파일 없이 원본을 유지했다. outputPath는 빈 값이다.
 */
export type JobResult =
  | { kind: "encoded"; inputBytes: number; outputBytes: number }
  | {
      kind: "kept-original";
      inputBytes: number;
      /** 인코딩하지 않고 유지한 이유. 없으면 결과물이 한도보다 컸던 것이다. */
      reason?: string;
    };

/**
 * - auto: 영상을 분석하고 짧게 시험해서 명령을 고른다.
 * - manual: 모든 영상에 옵션의 명령을 그대로 쓴다.
 */
export type EncodeMode = "auto" | "manual";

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
  /** 없으면 auto. */
  mode?: EncodeMode;
  /** auto에서 이만큼(%) 작아질 것으로 예상될 때만 인코딩한다. */
  minSavingPercent?: number;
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

export type ToolName = keyof ToolPaths;
