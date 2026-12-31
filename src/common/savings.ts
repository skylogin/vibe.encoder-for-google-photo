import type { Job } from "./types.js";

/** 파일 크기를 읽기 쉽게 적는다. macOS Finder처럼 1000 단위를 써서 Finder와 숫자가 같다. */
export const formatBytes = (bytes: number): string => {
  if (bytes >= 999_950_000) return `${(bytes / 1e9).toFixed(2)}GB`;
  if (bytes >= 999_950) return `${(bytes / 1e6).toFixed(1)}MB`;
  return `${Math.round(bytes / 1e3)}KB`;
};

const percentOf = (saved: number, input: number) => (input > 0 ? Math.round((saved / input) * 100) : 0);

/** 새 파일을 만든 작업의 크기 변화. 예: 170.0MB → 118.4MB (51.6MB, 30% 절약) */
export const savingTextOf = (job: Pick<Job, "result">): string | null => {
  if (job.result?.kind !== "encoded") return null;
  const { inputBytes, outputBytes } = job.result;
  const saved = inputBytes - outputBytes;
  return `${formatBytes(inputBytes)} → ${formatBytes(outputBytes)} (${formatBytes(saved)}, ${percentOf(saved, inputBytes)}% 절약)`;
};

/**
 * 목록에 있는 영상에서 줄인 용량을 더한다. 줄인 영상이 없으면 null이다.
 * 비율은 새로 인코딩한 영상만으로 계산한다. 원본을 유지한 영상은 개수만 알린다.
 */
export const totalSavingText = (jobs: ReadonlyArray<Pick<Job, "result">>): string | null => {
  let input = 0;
  let output = 0;
  let encoded = 0;
  let kept = 0;
  for (const { result } of jobs) {
    if (result?.kind === "kept-original") kept += 1;
    if (result?.kind !== "encoded") continue;
    encoded += 1;
    input += result.inputBytes;
    output += result.outputBytes;
  }
  const keptText = kept > 0 ? `원본 유지 ${kept}개` : null;
  if (encoded === 0) return keptText;
  const saved = input - output;
  const total = `영상 ${encoded}개에서 총 ${formatBytes(saved)} 절약 (${percentOf(saved, input)}%)`;
  return keptText ? `${total} · ${keptText}` : total;
};
