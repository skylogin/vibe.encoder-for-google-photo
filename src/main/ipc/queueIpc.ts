import { IpcMain } from "electron";
import type { Job } from "../../common/types.js";
import { JobQueue } from "../queue/jobQueue.js";

export const registerQueueIpc = (ipcMain: IpcMain, queue: JobQueue) => {
  ipcMain.handle("queue:add", async (_event, job: Job) => {
    queue.enqueue(job);
  });

  ipcMain.handle("queue:pause", () => queue.pause());
  ipcMain.handle("queue:resume", () => queue.resume());
  ipcMain.handle("queue:setConcurrency", (_event, value: number) =>
    queue.setMaxConcurrency(value)
  );
  ipcMain.handle("queue:cancel", (_event, jobId: string) => queue.cancel(jobId));
  ipcMain.handle("queue:delete", (_event, jobId: string) => queue.deleteJob(jobId));
  ipcMain.handle("queue:getLog", (_event, jobId: string) => queue.readJobLog(jobId));
  ipcMain.handle("queue:getMetadata", async (_event, filePath: string) =>
    queue.readMetadata(filePath)
  );
  ipcMain.handle("queue:compareMetadata", async (_event, sourcePath: string, encodedPath: string) =>
    queue.compareMetadata(sourcePath, encodedPath)
  );
  ipcMain.handle("queue:reorder", (_event, ids: string[]) => queue.reorderQueued(ids));
  ipcMain.handle("queue:startJob", (_event, jobId: string) => queue.startJob(jobId));
};
