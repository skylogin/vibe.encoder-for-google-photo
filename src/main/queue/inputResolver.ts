import fs from "node:fs";
import path from "node:path";
import { classifyInput, type ResolvedInputs } from "../../common/inputFilter.js";

export interface ResolveInputOptions {
  postfix: string;
  /** 폴더를 몇 단계까지 들어갈지. */
  maxDepth?: number;
  /** 너무 큰 폴더를 넣었을 때 멈추는 파일 수. */
  maxFiles?: number;
}

/**
 * 드롭한 경로를 큐에 넣을 영상 파일 목록으로 바꾼다.
 * 1. 폴더면 안의 파일을 이름 순서로 찾는다. 하위 폴더는 파일 다음에 들어간다(maxDepth까지).
 * 2. 파일마다 classifyInput으로 넣을지 본다.
 * 3. 같은 파일이 두 번 나오면 한 번만 넣는다.
 */
export const resolveInputs = async (
  inputs: string[],
  { postfix, maxDepth = 3, maxFiles = 2000 }: ResolveInputOptions
): Promise<ResolvedInputs> => {
  const result: ResolvedInputs = { files: [], skipped: [] };
  const seen = new Set<string>();

  const visit = async (filePath: string, depth: number): Promise<void> => {
    if (result.files.length >= maxFiles) return;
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
    const reason = classifyInput(filePath, postfix);
    if (reason) {
      result.skipped.push({ path: filePath, reason });
      return;
    }
    if (seen.has(filePath)) return;
    seen.add(filePath);
    result.files.push(filePath);
  };

  for (const input of inputs) {
    await visit(input, 0);
  }
  return result;
};
