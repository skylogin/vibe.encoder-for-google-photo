import type { EncodeOptions, Job } from "../../common/types.js";

export type UiJob = Job & { displayName: string };

/** 화면의 옵션 값. main과 같은 타입을 쓴다. */
export type UiOptions = EncodeOptions;
