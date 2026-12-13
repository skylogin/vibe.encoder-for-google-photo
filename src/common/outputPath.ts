/**
 * postfix에서 경로 구분자와 제어 문자를 지운다.
 * 이렇게 하면 출력 파일이 다른 폴더로 나가지 않는다.
 */
export const sanitizePostfix = (postfix: string): string =>
  // eslint-disable-next-line no-control-regex
  postfix.replace(/[/\\\u0000-\u001f]/g, "").slice(0, 64);

/**
 * 입력 경로와 postfix로 출력 경로를 만든다. 화면 미리보기와 main이 같은 함수를 쓴다.
 * 확장자는 원본 그대로 유지한다. 점으로 시작하는 이름(.mov)은 확장자가 없는 것으로 본다.
 */
export const buildOutputPath = (inputPath: string, postfix: string): string => {
  const safePostfix = sanitizePostfix(postfix);
  const lastSlash = Math.max(inputPath.lastIndexOf("/"), inputPath.lastIndexOf("\\"));
  const lastDot = inputPath.lastIndexOf(".");
  // 확장자가 없거나, 점이 폴더 이름에만 있거나, 이름이 점으로 시작하면 끝에 붙인다.
  if (lastDot <= lastSlash + 1) return `${inputPath}${safePostfix}`;
  return `${inputPath.slice(0, lastDot)}${safePostfix}${inputPath.slice(lastDot)}`;
};
