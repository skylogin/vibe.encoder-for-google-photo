/** 로그 팝업에 보여 줄 최대 줄 수. */
export const LOG_VIEW_LIMIT = 2000;

export const appendCapped = (lines: string[], line: string, limit: number) => {
  const next = lines.length >= limit ? lines.slice(lines.length - limit + 1) : lines.slice();
  next.push(line);
  return next;
};

/** 파일에서 읽은 줄과, 읽는 동안 들어온 실시간 줄을 겹치지 않게 합친다. */
export const mergeLogLines = (fromFile: string[], live: string[], limit: number) => {
  const seen = new Set(fromFile);
  const merged = [...fromFile, ...live.filter((l) => !seen.has(l))];
  return merged.slice(-limit);
};
