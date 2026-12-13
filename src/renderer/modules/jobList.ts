import type { JobStatusEvent } from "../../common/ipc.js";
import type { UiJob } from "./types.js";

/** 경로에서 파일 이름만 꺼낸다. macOS와 Windows 구분자를 모두 받는다. */
export const fileNameOf = (filePath: string): string => {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
};

/** main이 보낸 작업을 화면용 작업으로 바꾼다. */
export const toUiJob = (job: JobStatusEvent): UiJob => ({
  ...job,
  displayName: fileNameOf(job.inputPath)
});

/**
 * main의 작업 목록으로 화면 목록을 되살린다.
 * - main에 있는 작업은 main 순서와 값을 따른다.
 * - main에 없는 화면 작업(main이 거부해 실패로 보인 작업 등)은 뒤에 남긴다.
 */
export const mergeWithMainJobs = (local: UiJob[], fromMain: JobStatusEvent[]): UiJob[] => {
  const localById = new Map(local.map((j) => [j.id, j]));
  const mainIds = new Set(fromMain.map((j) => j.id));
  const restored = fromMain.map((job) => {
    const existing = localById.get(job.id);
    return existing ? { ...existing, ...job } : toUiJob(job);
  });
  return [...restored, ...local.filter((j) => !mainIds.has(j.id))];
};
