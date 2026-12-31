import type { Job } from "./types.js";

/**
 * 결과물이 원본의 이 비율보다 크면 버리고 원본을 유지한다.
 * 다시 인코딩하면 화질이 조금은 떨어진다. 5%도 줄지 않으면 바꿀 이유가 없다.
 */
export const MAX_OUTPUT_RATIO = 0.95;

/** 결과물이 넘으면 안 되는 크기(byte). */
export const sizeLimitFor = (inputBytes: number): number => Math.floor(inputBytes * MAX_OUTPUT_RATIO);

/** 결과물을 만들지 않고 원본을 유지한 작업인지 본다. */
export const isKeptOriginal = (job: Pick<Job, "result">): boolean =>
  job.result?.kind === "kept-original";

/** 원본을 유지한 이유. 화면과 로그가 같은 문장을 쓴다. */
export const KEPT_ORIGINAL_MESSAGE = `결과물이 원본의 ${MAX_OUTPUT_RATIO * 100}%보다 커서 새 파일을 만들지 않았습니다`;
