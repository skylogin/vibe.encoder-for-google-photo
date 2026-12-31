import type { Job, JobState } from "../../common/types.js";
import { totalSavingText } from "../../common/savings.js";

export interface BatchSummary {
  title: string;
  body: string;
}

type TrackedJob = Pick<Job, "id" | "state" | "inputBytes" | "progress" | "result">;

const WAITING: ReadonlySet<JobState> = new Set(["queued"]);
const ENDED: ReadonlySet<JobState> = new Set(["done", "failed", "canceled"]);

/**
 * 한 번에 넣은 영상들을 한 묶음으로 보고, 모두 끝났는지와 전체 진행률을 구한다.
 * 기다리거나 진행 중인 작업이 하나도 없으면 묶음이 끝난 것이다.
 */
export class BatchTracker {
  /** 이번 묶음에서 끝나거나 실패한 작업. */
  private readonly finished = new Map<string, TrackedJob>();

  /**
   * 작업 상태가 바뀔 때마다 부른다. 이 작업으로 묶음이 끝났으면 알릴 내용을 돌려준다.
   * 모두 취소해서 끝난 영상이 없으면 알리지 않는다.
   */
  onStatus(job: TrackedJob, jobs: ReadonlyArray<TrackedJob>): BatchSummary | null {
    if (job.state === "done" || job.state === "failed") this.finished.set(job.id, { ...job });
    else this.finished.delete(job.id);
    if (!ENDED.has(job.state) || jobs.some((j) => !ENDED.has(j.state))) return null;

    const finished = [...this.finished.values()];
    this.finished.clear();
    return finished.length > 0 ? summarize(finished) : null;
  }

  /**
   * 이번 묶음의 진행률(0~1). 원본 크기로 무게를 둔다.
   * 진행 중인 작업이 없으면 null이다.
   */
  progress(jobs: ReadonlyArray<TrackedJob>): number | null {
    const active = jobs.filter((j) => !ENDED.has(j.state) && !WAITING.has(j.state));
    if (active.length === 0) return null;
    const bytesOf = (job: TrackedJob) => job.inputBytes ?? 0;
    const sum = (items: Iterable<TrackedJob>, weight: (job: TrackedJob) => number) =>
      [...items].reduce((total, job) => total + bytesOf(job) * weight(job), 0);

    const finished = sum(this.finished.values(), () => 1);
    const total = finished + sum(active, () => 1) + sum(jobs.filter((j) => WAITING.has(j.state)), () => 1);
    if (total === 0) return 0;
    return Math.min(1, (finished + sum(active, (j) => (j.progress?.percent ?? 0) / 100)) / total);
  }
}

const summarize = (jobs: TrackedJob[]): BatchSummary => {
  const failed = jobs.filter((j) => j.state === "failed").length;
  const saving = totalSavingText(jobs);
  const failedText = failed > 0 ? `실패 ${failed}개는 목록에서 확인하세요` : null;
  return {
    title: failed > 0 ? "인코딩이 끝났습니다. 실패한 영상이 있습니다" : "인코딩을 모두 마쳤습니다",
    body: [saving, failedText].filter(Boolean).join(" · ")
  };
};
