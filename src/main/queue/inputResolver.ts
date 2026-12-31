import fs from "node:fs";
import path from "node:path";
import { classifyInput, MAX_INPUT_FILES, type ResolvedInputs } from "../../common/inputFilter.js";
import { buildOutputPath } from "../../common/outputPath.js";

export interface ResolveInputOptions {
  postfix: string;
  /** 예전에 결과물을 만든 postfix. 이 이름으로 끝나는 영상도 결과물로 본다. */
  usedPostfixes?: readonly string[];
  /** 폴더를 몇 단계까지 들어갈지. */
  maxDepth?: number;
  /** 한 번에 넣는 영상 수. 넘은 영상은 over-limit으로 돌려준다. */
  maxFiles?: number;
  /** 지금 목록에서 기다리거나 인코딩하는 파일인지 본다. */
  isQueued?: (filePath: string) => boolean;
}

/** 이 원본으로 만든 결과물이 옆에 있는지 본다. postfix가 없으면 원본과 이름이 같아 알 수 없다. */
const hasOutput = async (filePath: string, postfix: string): Promise<boolean> => {
  if (!postfix) return false;
  const stat = await fs.promises.stat(buildOutputPath(filePath, postfix)).catch(() => null);
  return stat?.isFile() === true && stat.size > 0;
};

/**
 * 드롭한 경로를 큐에 넣을 영상 파일 목록으로 바꾼다.
 * 1. 폴더면 안의 파일을 이름 순서로 찾는다. 하위 폴더는 파일 다음에 들어간다(maxDepth까지).
 * 2. 파일마다 classifyInput으로 넣을지 본다.
 * 3. 이미 목록에 있거나 결과물이 옆에 있는 원본은 뺀다. 몇 시간 걸리는 인코딩을 두 번 하지 않는다.
 * 4. 같은 파일이 두 번 나오면 한 번만 본다.
 * 5. maxFiles를 넘으면 넣지 않고 세기만 한다. 말없이 빼면 사용자가 모두 들어간 줄 안다.
 */
export const resolveInputs = async (
  inputs: string[],
  {
    postfix,
    usedPostfixes = [],
    maxDepth = 3,
    maxFiles = MAX_INPUT_FILES,
    isQueued = () => false
  }: ResolveInputOptions
): Promise<ResolvedInputs> => {
  const result: ResolvedInputs = { files: [], skipped: [], sizes: {} };
  const seen = new Set<string>();

  const visit = async (filePath: string, depth: number): Promise<void> => {
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      result.skipped.push({ path: filePath, reason: "not-found" });
      return;
    }
    if (stat.isDirectory()) {
      if (depth >= maxDepth) return;
      // 이 폴더의 파일을 먼저 이름 순서로 넣고, 하위 폴더는 그다음에 들어간다.
      const entries = (await fs.promises.readdir(filePath, { withFileTypes: true }))
        .filter((entry) => !entry.name.startsWith("."))
        .sort(
          (a, b) =>
            Number(a.isDirectory()) - Number(b.isDirectory()) || a.name.localeCompare(b.name)
        );
      for (const entry of entries) {
        await visit(path.join(filePath, entry.name), depth + 1);
      }
      return;
    }
    if (!stat.isFile()) return;
    if (seen.has(filePath)) return;
    seen.add(filePath);
    const reason = classifyInput(filePath, postfix, usedPostfixes);
    if (reason) {
      if (reason === "old-output") result.sizes[filePath] = stat.size;
      result.skipped.push({ path: filePath, reason });
      return;
    }
    if (isQueued(filePath)) {
      result.skipped.push({ path: filePath, reason: "in-queue" });
      return;
    }
    if (await hasOutput(filePath, postfix)) {
      result.sizes[filePath] = stat.size;
      result.skipped.push({ path: filePath, reason: "converted" });
      return;
    }
    if (result.files.length >= maxFiles) {
      result.skipped.push({ path: filePath, reason: "over-limit" });
      return;
    }
    result.sizes[filePath] = stat.size;
    result.files.push(filePath);
  };

  for (const input of inputs) {
    await visit(input, 0);
  }
  return result;
};
