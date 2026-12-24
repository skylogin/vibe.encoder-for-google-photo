import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * exiftool은 -TagsFromFile 경로의 %d, %f 같은 글자를 서식 코드로 읽는다. 끄는 방법이 없다.
 * 그래서 "100%done.mov"는 다른 경로로 바뀌고, 원본을 찾지 못한다.
 * 경로에 %가 있으면 임시 폴더에 안전한 이름의 심볼릭 링크를 만들어 그 경로로 실행한다.
 * 원본은 건드리지 않는다. 링크는 끝나면 지운다.
 */
export const withSafeSourcePath = async <T>(
  inputPath: string,
  use: (safePath: string) => Promise<T>
): Promise<T> => {
  if (!inputPath.includes("%")) return use(inputPath);
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "encoder-src-"));
  try {
    const ext = path.extname(inputPath);
    const link = path.join(dir, `source${ext.includes("%") ? "" : ext}`);
    await fs.promises.symlink(inputPath, link);
    return await use(link);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
};
