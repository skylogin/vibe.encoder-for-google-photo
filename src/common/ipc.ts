import type { EncodeOptions, Job, ProgressSnapshot } from "./types.js";

/** IPC 채널 이름. main과 preload가 같은 값을 쓴다. */
export const IpcChannel = {
  add: "queue:add",
  pause: "queue:pause",
  resume: "queue:resume",
  setConcurrency: "queue:setConcurrency",
  cancel: "queue:cancel",
  delete: "queue:delete",
  getLog: "queue:getLog",
  getMetadata: "queue:getMetadata",
  compareMetadata: "queue:compareMetadata",
  reorder: "queue:reorder",
  startJob: "queue:startJob",
  list: "queue:list",
  getEncodeOptions: "config:getEncodeOptions",
  setEncodeOptions: "config:setEncodeOptions",
  progressEvent: "job:progress",
  statusEvent: "job:status",
  logEvent: "job:log"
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
  pauseQueue: () => Promise<void>;
  reorderQueue: (ids: string[]) => Promise<void>;
  startJob: (jobId: string) => Promise<void>;
  /** main이 가진 작업 목록. 화면을 새로 열 때 목록을 되살린다. */
  listJobs: () => Promise<JobStatusEvent[]>;
  getEncodeOptions: () => Promise<EncodeOptions>;
  setEncodeOptions: (options: EncodeOptions) => Promise<EncodeOptions>;
  onProgress: (listener: (payload: JobProgressEvent) => void) => Unsubscribe;
  onStatus: (listener: (payload: JobStatusEvent) => void) => Unsubscribe;
  onLog: (listener: (payload: JobLogEvent) => void) => Unsubscribe;
}
