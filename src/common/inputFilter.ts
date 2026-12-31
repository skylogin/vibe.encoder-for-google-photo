/** 큐에 넣는 영상 확장자. 소문자로 비교한다. */
export const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set([".mov", ".mp4", ".m4v"]);

/** 한 번에 넣는 영상 수. 너무 큰 폴더를 넣어도 화면과 목록이 버틴다. */
export const MAX_INPUT_FILES = 2000;

export type SkipReason =
  | "not-video"
  | "temp-file"
  /** 이 앱이 만든 결과물이다. */
  | "already-encoded"
  /** 예전에 쓰던 postfix로 만든 결과물로 보인다. 사용자가 원하면 넣을 수 있다. */
  | "old-output"
  /** 결과물이 옆에 있는 원본이다. 사용자가 원하면 다시 넣을 수 있다. */
  | "converted"
  /** 지금 목록에서 기다리거나 인코딩하는 중이다. */
  | "in-queue"
  /** 한 번에 넣는 개수를 넘었다. */
  | "over-limit"
  | "hidden"
  | "not-found";

export const SKIP_REASON_LABEL: Record<SkipReason, string> = {
  "not-video": "영상 파일이 아님",
  "temp-file": "인코딩 중 임시 파일",
  "already-encoded": "이미 만든 결과물",
  "old-output": "예전 postfix로 만든 결과물",
  converted: "이미 변환한 원본",
  "in-queue": "이미 목록에 있음",
  "over-limit": `한 번에 넣는 ${MAX_INPUT_FILES.toLocaleString("ko-KR")}개를 넘은 영상`,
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
  /** 넣을 영상과, 빠졌지만 다시 넣을 수 있는 영상의 크기(byte). 화면이 전체 남은 시간을 구할 때 쓴다. */
  sizes: Record<string, number>;
}

const fileNameOf = (filePath: string) => {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 이름 끝이 postfix 또는 "postfix (n)"인지 본다. */
const endsWithPostfix = (base: string, postfix: string) =>
  postfix !== "" && new RegExp(`${escapeRegExp(postfix)}( \\(\\d+\\))?$`).test(base);

/**
 * 파일 하나를 큐에 넣을지 본다. 넣으면 null, 빼면 이유를 돌려준다.
 * - 확장자가 영상(.mov, .mp4, .m4v)이 아니면 뺀다. 사진·문서는 ffmpeg가 실패한다.
 * - 이 앱이 만든 임시 파일(.encoding.)과 결과물(이름 끝이 postfix 또는 postfix (n))은 뺀다.
 *   결과물을 다시 인코딩하면 화질만 떨어진다.
 * - usedPostfixes는 예전에 결과물을 만든 postfix다. postfix를 바꿔도 전에 만든 결과물을 알아본다.
 */
export const classifyInput = (
  filePath: string,
  postfix: string,
  usedPostfixes: readonly string[] = []
): SkipReason | null => {
  const name = fileNameOf(filePath);
  if (name.startsWith(".")) return "hidden";
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot).toLowerCase() : "";
  if (!VIDEO_EXTENSIONS.has(ext)) return "not-video";
  const base = name.slice(0, dot);
  if (/\.encoding$/i.test(base)) return "temp-file";
  if (endsWithPostfix(base, postfix)) return "already-encoded";
  if (usedPostfixes.some((used) => endsWithPostfix(base, used))) return "old-output";
  return null;
};

/** 제외 목록을 "이미 만든 결과물 2개, 영상 파일이 아님 1개"처럼 요약한다. */
export const summarizeSkipped = (skipped: SkippedInput[]): string => {
  const counts = new Map<SkipReason, number>();
  skipped.forEach((s) => counts.set(s.reason, (counts.get(s.reason) ?? 0) + 1));
  return [...counts].map(([reason, n]) => `${SKIP_REASON_LABEL[reason]} ${n.toLocaleString("ko-KR")}개`).join(", ");
};

/** 넣지 않은 파일을 화면에 알리는 문장. 개수를 넘은 영상이 있으면 이어서 넣는 방법도 알린다. */
export const describeSkipped = (skipped: SkippedInput[]): string => {
  const summary = `${skipped.length.toLocaleString("ko-KR")}개는 넣지 않았습니다: ${summarizeSkipped(skipped)}`;
  return skipped.some((s) => s.reason === "over-limit")
    ? `${summary}. 같은 폴더나 파일을 다시 넣으면 남은 영상을 이어서 담습니다.`
    : summary;
};
