import type { EncodeOptions, Job, ProgressSnapshot, ToolName } from "./types.js";
import type { ResolvedInputs } from "./inputFilter.js";

/** IPC 채널 이름. main과 preload가 같은 값을 쓴다. */
export const IpcChannel = {
  add: "queue:add",
  pause: "queue:pause",
  resume: "queue:resume",
  isPaused: "queue:isPaused",
  retry: "queue:retry",
  setConcurrency: "queue:setConcurrency",
  cancel: "queue:cancel",
  delete: "queue:delete",
  getLog: "queue:getLog",
  getMetadata: "queue:getMetadata",
  compareMetadata: "queue:compareMetadata",
  reorder: "queue:reorder",
  startJob: "queue:startJob",
  list: "queue:list",
  resolveInputs: "queue:resolveInputs",
  reveal: "queue:reveal",
  getEncodeOptions: "config:getEncodeOptions",
  setEncodeOptions: "config:setEncodeOptions",
  getMissingTools: "tools:getMissing",
  progressEvent: "job:progress",
  statusEvent: "job:status",
  logEvent: "job:log",
  pausedEvent: "queue:paused"
} as const;

/**
 * renderer가 보내는 작업 추가 요청.
 * 출력 경로는 보내지 않는다. main이 정한다.
 */
export interface AddJobRequest {
  id: string;
  inputPath: string;
  encodeOptions: EncodeOptions;
}

/** 상태 이벤트. 로그 줄은 job:log로 따로 보낸다. */
export type JobStatusEvent = Omit<Job, "logs">;

export interface JobProgressEvent {
  id: string;
  progress: ProgressSnapshot;
}

export interface JobLogEvent {
  id: string;
  message: string;
}

export interface MetadataPair {
  source: Record<string, unknown>;
  encoded: Record<string, unknown>;
}

/** 구독을 끊는 함수. */
export type Unsubscribe = () => void;

/** preload가 window.encoderApi로 내보내는 API. */
export interface EncoderApi {
  /** 드롭·첨부한 파일의 실제 경로. Electron 32부터 File.path가 없어서 webUtils를 쓴다. */
  getPathForFile: (file: File) => string;
  addJob: (request: AddJobRequest) => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;
  deleteJob: (jobId: string) => Promise<void>;
  getJobLog: (jobId: string) => Promise<string[]>;
  getMetadata: (filePath: string) => Promise<Record<string, unknown>>;
  compareMetadata: (sourcePath: string, encodedPath: string) => Promise<MetadataPair>;
  startQueue: () => Promise<void>;
  /** 다음 작업을 시작하지 않는다. 인코딩 중인 작업은 끝까지 한다. */
  pauseQueue: () => Promise<void>;
  isPaused: () => Promise<boolean>;
  /** 실패하거나 취소한 작업을 대기 목록 끝에 다시 넣는다. main에 없는 작업이면 false다. */
  retryJob: (jobId: string) => Promise<boolean>;
  reorderQueue: (ids: string[]) => Promise<void>;
  startJob: (jobId: string) => Promise<void>;
  /** main이 가진 작업 목록. 화면을 새로 열 때 목록을 되살린다. */
  listJobs: () => Promise<JobStatusEvent[]>;
  /** 드롭한 경로(파일·폴더)를 큐에 넣을 영상 목록으로 바꾼다. postfix로 결과물을 거른다. */
  resolveInputs: (paths: string[], postfix: string) => Promise<ResolvedInputs>;
  /** Finder에서 결과물을 보인다. 결과물이 없으면 원본을 보인다. 둘 다 없으면 false다. */
  revealJob: (jobId: string) => Promise<boolean>;
  getEncodeOptions: () => Promise<EncodeOptions>;
  setEncodeOptions: (options: EncodeOptions) => Promise<EncodeOptions>;
  /** 앱을 열 때 찾지 못한 도구. 비어 있으면 모두 있다. */
  getMissingTools: () => Promise<ToolName[]>;
  onProgress: (listener: (payload: JobProgressEvent) => void) => Unsubscribe;
  onStatus: (listener: (payload: JobStatusEvent) => void) => Unsubscribe;
  onLog: (listener: (payload: JobLogEvent) => void) => Unsubscribe;
  onPaused: (listener: (paused: boolean) => void) => Unsubscribe;
}
