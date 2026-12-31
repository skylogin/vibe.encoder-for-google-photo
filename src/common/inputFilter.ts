/** 큐에 넣는 영상 확장자. 소문자로 비교한다. */
export const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set([".mov", ".mp4", ".m4v"]);

export type SkipReason =
  | "not-video"
  | "temp-file"
  /** 이 앱이 만든 결과물이다. */
  | "already-encoded"
  /** 결과물이 옆에 있는 원본이다. 사용자가 원하면 다시 넣을 수 있다. */
  | "converted"
  /** 지금 목록에서 기다리거나 인코딩하는 중이다. */
  | "in-queue"
  | "hidden"
  | "not-found";

export const SKIP_REASON_LABEL: Record<SkipReason, string> = {
  "not-video": "영상 파일이 아님",
  "temp-file": "인코딩 중 임시 파일",
  "already-encoded": "이미 만든 결과물",
  converted: "이미 변환한 원본",
  "in-queue": "이미 목록에 있음",
  hidden: "숨김 파일",
  "not-found": "찾을 수 없음"
};

export interface SkippedInput {
  path: string;
  reason: SkipReason;
}

export interface ResolvedInputs {
  files: string[];
  skipped: SkippedInput[];
  /** 넣을 영상과 이미 변환한 원본의 크기(byte). 화면이 전체 남은 시간을 구할 때 쓴다. */
  sizes: Record<string, number>;
}

const fileNameOf = (filePath: string) => {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * 파일 하나를 큐에 넣을지 본다. 넣으면 null, 빼면 이유를 돌려준다.
 * - 확장자가 영상(.mov, .mp4, .m4v)이 아니면 뺀다. 사진·문서는 ffmpeg가 실패한다.
 * - 이 앱이 만든 임시 파일(.encoding.)과 결과물(이름 끝이 postfix 또는 postfix (n))은 뺀다.
 *   결과물을 다시 인코딩하면 화질만 떨어진다.
 */
export const classifyInput = (filePath: string, postfix: string): SkipReason | null => {
  const name = fileNameOf(filePath);
  if (name.startsWith(".")) return "hidden";
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot).toLowerCase() : "";
  if (!VIDEO_EXTENSIONS.has(ext)) return "not-video";
  const base = name.slice(0, dot);
  if (/\.encoding$/i.test(base)) return "temp-file";
  if (postfix && new RegExp(`${escapeRegExp(postfix)}( \\(\\d+\\))?$`).test(base)) {
    return "already-encoded";
  }
  return null;
};

/** 제외 목록을 "이미 만든 결과물 2개, 영상 파일이 아님 1개"처럼 요약한다. */
export const summarizeSkipped = (skipped: SkippedInput[]): string => {
  const counts = new Map<SkipReason, number>();
  skipped.forEach((s) => counts.set(s.reason, (counts.get(s.reason) ?? 0) + 1));
  return [...counts].map(([reason, n]) => `${SKIP_REASON_LABEL[reason]} ${n}개`).join(", ");
};
