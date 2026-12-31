import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";
import type {
  EncoderApi,
  IpcChannel as IpcChannelMap,
  JobLogEvent,
  JobProgressEvent,
  JobStatusEvent
} from "../common/ipc.js";

/**
 * sandbox 안의 preload는 다른 파일을 require할 수 없다.
 * 그래서 채널 이름을 여기 다시 적는다. 타입이 common/ipc.ts의 값과 같은지 검사한다.
 */
const IpcChannel: typeof IpcChannelMap = {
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
};

/** 이벤트를 구독하고, 구독을 끊는 함수를 돌려준다. */
const subscribe = <T>(channel: string, listener: (payload: T) => void) => {
  const handler = (_event: IpcRendererEvent, payload: T) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

const api: EncoderApi = {
  getPathForFile: (file) => webUtils.getPathForFile(file),
  addJob: (request) => ipcRenderer.invoke(IpcChannel.add, request),
  cancelJob: (jobId) => ipcRenderer.invoke(IpcChannel.cancel, jobId),
  deleteJob: (jobId) => ipcRenderer.invoke(IpcChannel.delete, jobId),
  getJobLog: (jobId) => ipcRenderer.invoke(IpcChannel.getLog, jobId),
  getMetadata: (filePath) => ipcRenderer.invoke(IpcChannel.getMetadata, filePath),
  compareMetadata: (sourcePath, encodedPath) =>
    ipcRenderer.invoke(IpcChannel.compareMetadata, sourcePath, encodedPath),
  startQueue: () => ipcRenderer.invoke(IpcChannel.resume),
  pauseQueue: () => ipcRenderer.invoke(IpcChannel.pause),
  isPaused: () => ipcRenderer.invoke(IpcChannel.isPaused),
  retryJob: (jobId) => ipcRenderer.invoke(IpcChannel.retry, jobId),
  reorderQueue: (ids) => ipcRenderer.invoke(IpcChannel.reorder, ids),
  startJob: (jobId) => ipcRenderer.invoke(IpcChannel.startJob, jobId),
  listJobs: () => ipcRenderer.invoke(IpcChannel.list),
  resolveInputs: (paths, postfix) => ipcRenderer.invoke(IpcChannel.resolveInputs, paths, postfix),
  revealJob: (jobId) => ipcRenderer.invoke(IpcChannel.reveal, jobId),
  getEncodeOptions: () => ipcRenderer.invoke(IpcChannel.getEncodeOptions),
  setEncodeOptions: (options) => ipcRenderer.invoke(IpcChannel.setEncodeOptions, options),
  getMissingTools: () => ipcRenderer.invoke(IpcChannel.getMissingTools),
  onProgress: (listener) => subscribe<JobProgressEvent>(IpcChannel.progressEvent, listener),
  onStatus: (listener) => subscribe<JobStatusEvent>(IpcChannel.statusEvent, listener),
  onLog: (listener) => subscribe<JobLogEvent>(IpcChannel.logEvent, listener),
  onPaused: (listener) => subscribe<boolean>(IpcChannel.pausedEvent, listener)
};

contextBridge.exposeInMainWorld("encoderApi", api);

declare global {
  interface Window {
    encoderApi?: EncoderApi;
  }
}
