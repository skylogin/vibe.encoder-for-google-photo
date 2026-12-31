import fs from "node:fs";
import path from "node:path";
import type { EncodeOptions, ToolPaths } from "../../common/types.js";
import { DEFAULT_ENCODE_OPTIONS, DEFAULT_TOOL_PATHS } from "../../common/defaults.js";
import { sanitizePostfix } from "../../common/outputPath.js";
import { sanitizeEncodeOptions } from "../ipc/validate.js";

export interface AppConfig {
  concurrency: number;
  /** ffmpeg·ffprobe·exiftool 실행 파일 경로. 이전 설정 파일과 맞추려고 키 이름을 유지한다. */
  ffmpeg: ToolPaths;
  /** 마지막으로 쓴 인코딩 옵션. */
  encodeOptions: EncodeOptions;
  /** 결과물을 만든 적이 있는 postfix. 최근 것이 앞에 온다. */
  usedPostfixes: string[];
}

/** 기억하는 postfix 수. */
const MAX_USED_POSTFIXES = 20;

export const CONFIG_FILE_NAME = "config.json";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const toolPath = (value: unknown, fallback: string) =>
  typeof value === "string" && value.trim() && !value.includes("\0") ? value.trim() : fallback;

const uniquePostfixes = (values: unknown[]): string[] => {
  const postfixes = values.flatMap((v) => (typeof v === "string" ? sanitizePostfix(v) : [])).filter(Boolean);
  return [...new Set(postfixes)].slice(0, MAX_USED_POSTFIXES);
};

/** 파일 내용을 검사해 설정으로 바꾼다. 틀린 값은 기본값으로 바꾼다. */
export const normalizeConfig = (raw: unknown): AppConfig => {
  const r = isRecord(raw) ? raw : {};
  const tools = isRecord(r.ffmpeg) ? r.ffmpeg : {};
  const concurrency =
    typeof r.concurrency === "number" && Number.isInteger(r.concurrency)
      ? Math.min(Math.max(r.concurrency, 1), 8)
      : 1;
  const encodeOptions = sanitizeEncodeOptions(r.encodeOptions ?? DEFAULT_ENCODE_OPTIONS);
  return {
    concurrency,
    ffmpeg: {
      ffmpeg: toolPath(tools.ffmpeg, DEFAULT_TOOL_PATHS.ffmpeg),
      ffprobe: toolPath(tools.ffprobe, DEFAULT_TOOL_PATHS.ffprobe),
      exiftool: toolPath(tools.exiftool, DEFAULT_TOOL_PATHS.exiftool)
    },
    encodeOptions,
    // 이 값이 없던 때의 설정 파일이면, 그때 쓰던 postfix로 결과물을 만들었다고 본다.
    usedPostfixes: uniquePostfixes(
      Array.isArray(r.usedPostfixes)
        ? r.usedPostfixes
        : [encodeOptions.outputPostfix, DEFAULT_ENCODE_OPTIONS.outputPostfix]
    )
  };
};

/**
 * 설정 파일(config.json)을 읽고 쓴다.
 * 위치는 호출하는 쪽이 정한다. 앱에서는 userData 폴더를 쓴다.
 */
export class ConfigManager {
  readonly configPath: string;
  private cache: AppConfig;
  /** 파일에 있던 다른 키. 쓸 때 지우지 않는다. */
  private extra: Record<string, unknown> = {};

  constructor(baseDir: string) {
    fs.mkdirSync(baseDir, { recursive: true });
    this.configPath = path.join(baseDir, CONFIG_FILE_NAME);
    this.cache = this.load();
  }

  getConfig(): AppConfig {
    return this.cache;
  }

  getEncodeOptions(): EncodeOptions {
    return { ...this.cache.encodeOptions };
  }

  /** 옵션을 검사해 저장하고, 저장한 값을 돌려준다. */
  setEncodeOptions(raw: unknown): EncodeOptions {
    const encodeOptions = sanitizeEncodeOptions(raw);
    this.cache = { ...this.cache, encodeOptions };
    this.save();
    return { ...encodeOptions };
  }

  getUsedPostfixes(): readonly string[] {
    return this.cache.usedPostfixes;
  }

  /** 결과물을 만든 postfix를 기억한다. 비어 있으면 원본과 이름이 같아 기억하지 않는다. */
  rememberPostfix(postfix: string | undefined) {
    const [latest] = this.cache.usedPostfixes;
    const next = uniquePostfixes([postfix, ...this.cache.usedPostfixes]);
    if (next[0] === latest) return;
    this.cache = { ...this.cache, usedPostfixes: next };
    this.save();
  }

  private save() {
    const tmp = `${this.configPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...this.extra, ...this.cache }, null, 2), "utf8");
    fs.renameSync(tmp, this.configPath);
  }

  private load(): AppConfig {
    if (!fs.existsSync(this.configPath)) {
      const config = normalizeConfig({});
      this.cache = config;
      this.save();
      return config;
    }
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(this.configPath, "utf8"));
      if (isRecord(raw)) {
        const { concurrency: _c, ffmpeg: _f, encodeOptions: _e, usedPostfixes: _u, ...rest } = raw;
        this.extra = rest;
      }
      return normalizeConfig(raw);
    } catch (error) {
      // 깨진 파일은 덮어쓰지 않는다. 사용자가 고칠 수 있게 둔다.
      console.error("[config] failed to load, using defaults", error);
      return normalizeConfig({});
    }
  }
}
