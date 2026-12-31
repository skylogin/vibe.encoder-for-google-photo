import path from "node:path";
import type { AddJobRequest } from "../../common/ipc.js";
import type { EncodeMode, EncodeOptions, VideoEncoder } from "../../common/types.js";
import {
  DEFAULT_ENCODE_OPTIONS,
  DEFAULT_MIN_SAVING_PERCENT,
  DEFAULT_VT_QUALITY,
  MIN_SAVING_RANGE,
  X265_PRESETS
} from "../../common/defaults.js";
import { sanitizePostfix } from "../../common/outputPath.js";

/**
 * renderer에서 온 값은 믿지 않는다.
 * 범위를 벗어난 값과 모르는 값은 기본값으로 바꾼다.
 */

const ENCODERS: readonly VideoEncoder[] = ["libx265", "hevc_videotoolbox"];
const MODES: readonly EncodeMode[] = ["auto", "manual"];
/** x265-params는 key=value를 :로 이은 형식이다. 다른 글자는 받지 않는다. */
const X265_PARAMS_PATTERN = /^[A-Za-z0-9_.=:+-]{0,512}$/;
/** renderer는 crypto.randomUUID()로 id를 만든다. */
const JOB_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const intInRange = (value: unknown, min: number, max: number, fallback: number) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const n = Math.round(value);
  return n < min || n > max ? fallback : n;
};

const bool = (value: unknown, fallback: boolean) =>
  typeof value === "boolean" ? value : fallback;

export const sanitizeEncodeOptions = (raw: unknown): EncodeOptions => {
  const d = DEFAULT_ENCODE_OPTIONS;
  const o = isRecord(raw) ? raw : {};
  const preset =
    typeof o.preset === "string" && (X265_PRESETS as readonly string[]).includes(o.preset)
      ? o.preset
      : d.preset;
  const encoder = ENCODERS.includes(o.encoder as VideoEncoder)
    ? (o.encoder as VideoEncoder)
    : (d.encoder as VideoEncoder);
  const x265Params =
    typeof o.x265Params === "string" && X265_PARAMS_PATTERN.test(o.x265Params)
      ? o.x265Params
      : d.x265Params;
  const outputPostfix =
    typeof o.outputPostfix === "string" ? sanitizePostfix(o.outputPostfix) : d.outputPostfix;

  return {
    crf: intInRange(o.crf, 0, 51, d.crf),
    preset,
    threads: intInRange(o.threads, 0, 64, d.threads),
    nice: intInRange(o.nice, -20, 19, d.nice),
    x265Params,
    tagHvc1: bool(o.tagHvc1, d.tagHvc1),
    copyMetadata: bool(o.copyMetadata, d.copyMetadata),
    copyTimestamps: bool(o.copyTimestamps, d.copyTimestamps),
    outputPostfix,
    runCaffeinate: bool(o.runCaffeinate, d.runCaffeinate),
    encoder,
    vtQuality: intInRange(o.vtQuality, 1, 100, DEFAULT_VT_QUALITY),
    // 예전 설정 파일에는 두 값이 없다. 기본값으로 채운다.
    mode: MODES.includes(o.mode as EncodeMode) ? (o.mode as EncodeMode) : d.mode,
    minSavingPercent: intInRange(
      o.minSavingPercent,
      MIN_SAVING_RANGE.min,
      MIN_SAVING_RANGE.max,
      DEFAULT_MIN_SAVING_PERCENT
    )
  };
};

/**
 * 작업 추가 요청을 검사한다. 잘못된 요청이면 Error를 던진다.
 * 출력 경로 등 다른 필드는 버린다.
 */
export const parseAddJobRequest = (
  raw: unknown,
  platformPath: Pick<typeof path, "isAbsolute"> = path
): AddJobRequest => {
  if (!isRecord(raw)) throw new Error("작업 요청 형식이 잘못되었습니다.");
  const { id, inputPath } = raw;
  if (typeof id !== "string" || !JOB_ID_PATTERN.test(id)) {
    throw new Error("작업 id가 잘못되었습니다.");
  }
  if (
    typeof inputPath !== "string" ||
    inputPath.length === 0 ||
    inputPath.length > 4096 ||
    inputPath.includes("\0") ||
    !platformPath.isAbsolute(inputPath)
  ) {
    throw new Error("입력 파일 경로가 잘못되었습니다. 절대 경로만 받습니다.");
  }
  return { id, inputPath, encodeOptions: sanitizeEncodeOptions(raw.encodeOptions) };
};

export const parseString = (raw: unknown, name: string, maxLength = 4096): string => {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > maxLength || raw.includes("\0")) {
    throw new Error(`${name} 값이 잘못되었습니다.`);
  }
  return raw;
};

export const parseAbsolutePath = (raw: unknown, name: string): string => {
  const value = parseString(raw, name);
  if (!path.isAbsolute(value)) throw new Error(`${name}은 절대 경로여야 합니다.`);
  return value;
};

/** 절대 경로 배열을 검사한다. 상대 경로나 이상한 값이 하나라도 있으면 거부한다. */
export const parseAbsolutePathArray = (raw: unknown, name: string): string[] => {
  if (!Array.isArray(raw) || raw.length > 10000) throw new Error(`${name} 값이 잘못되었습니다.`);
  return raw.map((item) => parseAbsolutePath(item, name));
};

export const parseStringArray = (raw: unknown, name: string): string[] => {
  if (!Array.isArray(raw) || raw.length > 10000) throw new Error(`${name} 값이 잘못되었습니다.`);
  return raw.map((item) => parseString(item, name, 64));
};
