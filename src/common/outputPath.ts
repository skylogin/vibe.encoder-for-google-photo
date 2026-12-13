/**
 * 입력 경로와 postfix로 출력 경로를 만든다.
 * 확장자는 원본 그대로 유지한다.
 */
export const buildOutputPath = (inputPath: string, postfix: string): string => {
  const lastSlash = Math.max(inputPath.lastIndexOf("/"), inputPath.lastIndexOf("\\"));
  const lastDot = inputPath.lastIndexOf(".");
  // 확장자가 없거나, 점이 폴더 이름에만 있으면 끝에 붙인다.
  if (lastDot === -1 || lastDot < lastSlash) return `${inputPath}${postfix}`;
  const base = inputPath.slice(0, lastDot);
  const ext = inputPath.slice(lastDot);
  return `${base}${postfix}${ext}`;
};
