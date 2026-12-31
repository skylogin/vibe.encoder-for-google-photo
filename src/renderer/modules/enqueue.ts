import { buildOutputPath } from "../../common/outputPath.js";
import type { UiJob, UiOptions } from "./types.js";
import { fileNameOf } from "./jobList.js";

/** 고른 경로마다 대기 작업을 하나씩 만든다. */
export const createQueuedJobs = (
  paths: string[],
  options: UiOptions,
  sizes: Readonly<Record<string, number>> = {},
  now = Date.now()
): UiJob[] =>
  paths.map((inputPath) => ({
    id: crypto.randomUUID(),
    inputPath,
    // 화면 표시용 예상 경로다. 실제 경로는 main이 정해 상태 이벤트로 알려 준다.
    outputPath: buildOutputPath(inputPath, options.outputPostfix),
    displayName: fileNameOf(inputPath),
    createdAt: now,
    updatedAt: now,
    inputBytes: sizes[inputPath],
    state: "queued",
    progress: { percent: 0, outTimeMs: 0 },
    encodeOptions: { ...options }
  }));
