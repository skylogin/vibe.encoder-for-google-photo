import fs from "node:fs";
import path from "node:path";
import type { ToolName, ToolPaths } from "../../common/types.js";

/**
 * Finder에서 연 앱은 터미널의 PATH를 받지 못한다. 그래서 흔한 설치 위치를 더 찾아본다.
 * 순서: Homebrew(Apple Silicon), Homebrew(Intel)와 직접 설치, MacPorts
 */
const MAC_TOOL_DIRS = ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin"];

export interface FindToolOptions {
  envPath?: string;
  platform?: NodeJS.Platform;
  isExecutable?: (filePath: string) => boolean;
}

const canExecute = (filePath: string): boolean => {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
};

/**
 * 실행 파일의 전체 경로를 찾는다. 찾지 못하면 null이다.
 * 설정에 경로를 적었으면 그 파일만 본다. 이름만 있으면 PATH를 먼저 보고 흔한 위치를 본다.
 */
export const findTool = (
  command: string,
  {
    envPath = process.env.PATH ?? "",
    platform = process.platform,
    isExecutable = canExecute
  }: FindToolOptions = {}
): string | null => {
  if (/[/\\]/.test(command)) return isExecutable(command) ? command : null;
  const dirs = [
    ...envPath.split(path.delimiter).filter(Boolean),
    ...(platform === "darwin" ? MAC_TOOL_DIRS : [])
  ];
  const names = platform === "win32" ? [`${command}.exe`, command] : [command];
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
};

export interface FoundTools {
  /** 찾은 도구는 전체 경로, 찾지 못한 도구는 설정에 적힌 값이다. */
  paths: ToolPaths;
  missing: ToolName[];
}

export const findTools = (configured: ToolPaths, options: FindToolOptions = {}): FoundTools => {
  const paths = { ...configured };
  const missing: ToolName[] = [];
  (Object.keys(configured) as ToolName[]).forEach((name) => {
    const found = findTool(configured[name], options);
    if (found) paths[name] = found;
    else missing.push(name);
  });
  return { paths, missing };
};
