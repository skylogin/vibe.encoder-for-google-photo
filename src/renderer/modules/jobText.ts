import { isKeptOriginal, KEPT_ORIGINAL_MESSAGE } from "../../common/sizeLimit.js";
import type { JobState } from "../../common/types.js";
import type { UiJob } from "./types.js";

/** 화면에 보일 작업 상태. */
export const STATE_LABEL: Readonly<Record<JobState, string>> = {
  queued: "대기 중",
  analyzing: "분석 중",
  running: "인코딩 중",
  postprocess: "촬영 정보 복사 중",
  verifying: "확인 중",
  done: "완료",
  failed: "실패",
  canceled: "취소함",
  canceling: "취소하는 중"
};

/** 한 번에 지울 수 있는 작업. 실패한 작업은 이유를 보거나 다시 시도할 수 있게 남긴다. */
export const isClearable = (job: Pick<UiJob, "state">): boolean =>
  job.state === "done" || job.state === "canceled";

/** 일시정지했을 때 지금 영상과 다음 영상이 어떻게 되는지 알린다. */
export const pausedTextOf = (hasActive: boolean): string =>
  hasActive
    ? "일시정지했습니다. 지금 진행 중인 영상은 끝까지 하고, 다음 영상은 시작하지 않습니다."
    : "일시정지했습니다. 다시 시작을 누르면 대기 중인 영상부터 이어서 합니다.";

/**
 * 어떤 명령을 골랐는지, 왜 원본을 유지했는지 한 줄로 만든다.
 * 수동 모드는 항상 옵션의 명령을 쓰므로 따로 보일 것이 없다.
 */
export const planTextOf = (
  job: Pick<UiJob, "state" | "encodeOptions" | "plan" | "result" | "interrupted">
): string | null => {
  if (isKeptOriginal(job)) {
    return (job.result?.kind === "kept-original" && job.result.reason) || KEPT_ORIGINAL_MESSAGE;
  }
  if (job.state === "queued" && job.interrupted) {
    return "인코딩하던 중에 앱이 꺼져서 처음부터 다시 합니다";
  }
  if (job.encodeOptions?.mode === "manual") return null;
  if (job.state === "analyzing") return "짧게 시험해서 이 영상에 맞는 명령을 고르는 중입니다";
  const { candidate, reason } = job.plan ?? {};
  return candidate ? `${candidate.label} · ${reason}` : null;
};
