import { isKeptOriginal, KEPT_ORIGINAL_MESSAGE } from "../../common/sizeLimit.js";
import type { UiJob } from "./types.js";

/**
 * 어떤 명령을 골랐는지, 왜 원본을 유지했는지 한 줄로 만든다.
 * 수동 모드는 항상 옵션의 명령을 쓰므로 따로 보일 것이 없다.
 */
export const planTextOf = (
  job: Pick<UiJob, "state" | "encodeOptions" | "plan" | "result">
): string | null => {
  if (isKeptOriginal(job)) {
    return (job.result?.kind === "kept-original" && job.result.reason) || KEPT_ORIGINAL_MESSAGE;
  }
  if (job.encodeOptions?.mode === "manual") return null;
  if (job.state === "analyzing") return "짧게 시험해서 이 영상에 맞는 명령을 고르는 중입니다";
  const { candidate, reason } = job.plan ?? {};
  return candidate ? `${candidate.label} · ${reason}` : null;
};
