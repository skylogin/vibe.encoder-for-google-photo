import type { ToolName } from "../../common/types.js";

/** 찾지 못한 도구와 설치 방법을 알린다. 모두 있으면 null이다. */
export const missingToolsText = (missing: ToolName[]): string | null => {
  if (missing.length === 0) return null;
  // ffprobe는 ffmpeg를 설치하면 함께 들어온다.
  const packages = [...new Set(missing.map((name) => (name === "ffprobe" ? "ffmpeg" : name)))];
  return (
    `${missing.join(", ")} 도구를 찾지 못해 인코딩할 수 없습니다. ` +
    `터미널에서 brew install ${packages.join(" ")} 명령으로 설치한 뒤 앱을 다시 열어 주세요. ` +
    "다른 곳에 설치했다면 config.json에 경로를 적어 주세요."
  );
};
