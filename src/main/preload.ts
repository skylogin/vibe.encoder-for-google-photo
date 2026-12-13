import { contextBridge, ipcRenderer } from "electron";
import type { Job } from "../common/types.js";

contextBridge.exposeInMainWorld("encoderApi", {
  addJob: (job: Job) => ipcRenderer.invoke("queue:add", job),
  cancelJob: (jobId: string) => ipcRenderer.invoke("queue:cancel", jobId),
  deleteJob: (jobId: string) => ipcRenderer.invoke("queue:delete", jobId),
  getJobLog: (jobId: string) => ipcRenderer.invoke("queue:getLog", jobId),
  getMetadata: (filePath: string) => ipcRenderer.invoke("queue:getMetadata", filePath),
  compareMetadata: (sourcePath: string, encodedPath: string) =>
    ipcRenderer.invoke("queue:compareMetadata", sourcePath, encodedPath),
  startQueue: () => ipcRenderer.invoke("queue:resume"),
  pauseQueue: () => ipcRenderer.invoke("queue:pause"),
  reorderQueue: (ids: string[]) => ipcRenderer.invoke("queue:reorder", ids),
  startJob: (jobId: string) => ipcRenderer.invoke("queue:startJob", jobId),
  onProgress: (listener: (event: unknown, payload: unknown) => void) =>
    ipcRenderer.on("job:progress", listener),
  onStatus: (listener: (event: unknown, payload: unknown) => void) =>
    ipcRenderer.on("job:status", listener),
  onLog: (listener: (event: unknown, payload: unknown) => void) =>
    ipcRenderer.on("job:log", listener)
});

declare global {
  interface Window {
    encoderApi: {
      addJob: (job: Job) => Promise<void>;
      cancelJob: (jobId: string) => Promise<void>;
      deleteJob: (jobId: string) => Promise<void>;
      getJobLog: (jobId: string) => Promise<string[]>;
      getMetadata: (filePath: string) => Promise<Record<string, unknown>>;
      compareMetadata: (
        sourcePath: string,
        encodedPath: string
      ) => Promise<{ source: Record<string, unknown>; encoded: Record<string, unknown> }>;
      startQueue: () => Promise<void>;
      pauseQueue: () => Promise<void>;
      reorderQueue: (ids: string[]) => Promise<void>;
      startJob: (jobId: string) => Promise<void>;
      onProgress: (listener: (event: unknown, payload: unknown) => void) => void;
      onStatus: (listener: (event: unknown, payload: unknown) => void) => void;
      onLog: (listener: (event: unknown, payload: unknown) => void) => void;
    };
  }
}
