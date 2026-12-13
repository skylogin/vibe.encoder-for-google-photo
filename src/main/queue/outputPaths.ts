import path from "node:path";

/**
 * postfix에서 경로 구분자와 제어 문자를 지운다.
 * 이렇게 하면 출력 파일이 다른 폴더로 나가지 않는다.
 */
export const sanitizePostfix = (postfix: string): string =>
  // eslint-disable-next-line no-control-regex
  postfix.replace(/[/\\\u0000-\u001f]/g, "").slice(0, 64);

const splitExt = (filePath: string) => {
  const ext = path.extname(filePath);
  return { base: ext ? filePath.slice(0, -ext.length) : filePath, ext };
};

/** 대소문자를 구분하지 않는 파일 시스템(macOS, Windows)을 고려해 같은 경로인지 본다. */
export const isSamePath = (a: string, b: string, platform: NodeJS.Platform = process.platform) => {
  const na = path.resolve(a);
  const nb = path.resolve(b);
  if (platform === "darwin" || platform === "win32") return na.toLowerCase() === nb.toLowerCase();
  return na === nb;
};

export interface ResolveOutputOptions {
  inputPath: string;
  postfix: string;
  /** 디스크에 파일이 있는지 확인한다. */
  exists: (candidate: string) => boolean;
  /** 다른 작업이 이미 쓰기로 예약한 경로. */
  reserved?: Iterable<string>;
  platform?: NodeJS.Platform;
}

/**
 * 원본과 기존 파일을 절대 덮어쓰지 않는 출력 경로를 고른다.
 * 1. 원본 이름 + postfix + 원본 확장자를 만든다.
 * 2. 그 경로가 원본이거나, 이미 있거나, 예약돼 있으면 " (1)", " (2)" ...를 붙인다.
 */
export const resolveOutputPath = ({
  inputPath,
  postfix,
  exists,
  reserved = [],
  platform = process.platform
}: ResolveOutputOptions): string => {
  if (!path.isAbsolute(inputPath)) {
    throw new Error(`입력 경로가 절대 경로가 아닙니다: ${inputPath}`);
  }
  const reservedList = [...reserved];
  const { base, ext } = splitExt(inputPath);
  const safePostfix = sanitizePostfix(postfix);
  const taken = (candidate: string) =>
    isSamePath(candidate, inputPath, platform) ||
    reservedList.some((r) => isSamePath(candidate, r, platform)) ||
    exists(candidate) ||
    exists(tempPathFor(candidate));

  let candidate = `${base}${safePostfix}${ext}`;
  for (let n = 1; taken(candidate); n++) {
    if (n > 999) throw new Error(`사용할 수 있는 출력 파일 이름이 없습니다: ${inputPath}`);
    candidate = `${base}${safePostfix} (${n})${ext}`;
  }
  return candidate;
};

/**
 * 인코딩 중에 쓸 임시 파일 경로를 만든다.
 * ffmpeg가 컨테이너 형식을 확장자로 고르므로 원래 확장자를 끝에 유지한다.
 */
export const tempPathFor = (finalPath: string): string => {
  const { base, ext } = splitExt(finalPath);
  return `${base}.encoding${ext}`;
};
