import type { Job, JobState } from "./types.js";

/** 남은 시간을 읽기 쉽게 적는다. 예: 45초, 12분, 3시간 5분 */
export const formatDuration = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}초`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}분`;
  const rest = minutes % 60;
  const hours = `${Math.floor(minutes / 60)}시간`;
  return rest ? `${hours} ${rest}분` : hours;
};

type TimedJob = Pick<Job, "state" | "inputBytes" | "startedAt" | "elapsedMs" | "progress">;

const ACTIVE: ReadonlySet<JobState> = new Set(["analyzing", "running", "postprocess", "verifying"]);

/**
 * 진행 중인 영상과 대기 중인 영상이 모두 끝나기까지 남은 시간(ms)을 어림한다.
 * 끝난 영상과 지금 영상에서 1byte에 걸린 시간을 구해 나머지 영상의 크기에 곱한다.
 * 원본을 유지해 일찍 끝난 영상도 넣어서, 남은 영상 중 일부도 일찍 끝날 것을 반영한다.
 * 아직 기준이 없으면 null이다.
 */
export const estimateRemainingMs = (jobs: ReadonlyArray<TimedJob>, now: number): number | null => {
  let spentMs = 0;
  let spentBytes = 0;
  const add = (ms: number, bytes: number | undefined) => {
    if (!bytes) return;
    spentMs += ms;
    spentBytes += bytes;
  };

  const active = jobs.filter((j) => ACTIVE.has(j.state));
  for (const job of jobs) {
    if (job.state === "done" && job.elapsedMs !== undefined) add(job.elapsedMs, job.inputBytes);
  }
  for (const job of active) {
    const etaMs = job.state === "running" ? job.progress?.etaMs : undefined;
    if (etaMs !== undefined && job.startedAt) add(now - job.startedAt + etaMs, job.inputBytes);
  }
  if (spentBytes === 0) return null;

  const expectedMs = (job: TimedJob) => (job.inputBytes ?? 0) * (spentMs / spentBytes);
  const activeMs = active.map((job) => {
    if (job.state === "postprocess" || job.state === "verifying") return 0;
    const etaMs = job.state === "running" ? job.progress?.etaMs : undefined;
    return etaMs ?? Math.max(0, expectedMs(job) - (now - (job.startedAt ?? now)));
  });
  const queuedMs = jobs.filter((j) => j.state === "queued").reduce((sum, j) => sum + expectedMs(j), 0);
  const totalMs = activeMs.reduce((a, b) => a + b, queuedMs);
  // 여러 개를 함께 돌리면 나눠서 끝낸다. 그래도 가장 오래 남은 영상보다 먼저 끝나지는 않는다.
  return Math.max(totalMs / Math.max(1, active.length), ...activeMs);
};
