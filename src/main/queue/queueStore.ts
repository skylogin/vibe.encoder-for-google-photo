import fs from "node:fs";
import path from "node:path";
import type { EncodeOptions } from "../../common/types.js";
import { parseAddJobRequest } from "../ipc/validate.js";
import { isSamePath } from "./outputPaths.js";

export const QUEUE_FILE_NAME = "queue.json";
const FILE_VERSION = 1;

/** 다음 실행에서 되살릴 작업. 끝났거나 취소한 작업은 저장하지 않는다. */
export interface StoredJob {
  id: string;
  inputPath: string;
  encodeOptions: EncodeOptions;
  createdAt: number;
  state: "queued" | "failed";
  /** 인코딩하던 중에 앱이 꺼졌다. 처음부터 다시 해야 한다. */
  interrupted?: boolean;
  /** 인코딩하던 임시 파일. 앱이 갑자기 꺼졌으면 남아 있을 수 있다. */
  tempPath?: string;
  error?: string;
}

export interface StoredQueue {
  jobs: StoredJob[];
  /** 일시정지한 채로 껐으면 다음에도 멈춘 채로 연다. */
  paused: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 기록된 임시 파일이 이 앱이 만든 것인지 본다. 지우기 전에 확인한다.
 * 원본과 같은 폴더에 있고, 이름이 "<이름>.encoding.<확장자>"여야 한다.
 */
export const isOwnTempPath = (tempPath: unknown, inputPath: string): tempPath is string =>
  typeof tempPath === "string" &&
  !tempPath.includes("\0") &&
  path.isAbsolute(tempPath) &&
  path.dirname(tempPath) === path.dirname(inputPath) &&
  /\.encoding(\.[^./\\]+)?$/.test(path.basename(tempPath)) &&
  !isSamePath(tempPath, inputPath);

/** 파일 내용을 검사한다. 잘못된 작업은 버리고 나머지는 살린다. */
export const parseStoredQueue = (raw: unknown): StoredQueue => {
  if (!isRecord(raw) || !Array.isArray(raw.jobs)) return { jobs: [], paused: false };
  return { jobs: parseStoredJobs(raw.jobs), paused: raw.paused === true };
};

const parseStoredJobs = (items: unknown[]): StoredJob[] => {
  const seen = new Set<string>();
  return items.flatMap((item: unknown): StoredJob[] => {
    if (!isRecord(item)) return [];
    try {
      const { id, inputPath, encodeOptions } = parseAddJobRequest(item);
      if (seen.has(id)) return [];
      seen.add(id);
      return [
        {
          id,
          inputPath,
          encodeOptions,
          createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
          state: item.state === "failed" ? "failed" : "queued",
          interrupted: item.interrupted === true ? true : undefined,
          tempPath: isOwnTempPath(item.tempPath, inputPath) ? item.tempPath : undefined,
          error: typeof item.error === "string" ? item.error.slice(0, 2000) : undefined
        }
      ];
    } catch (error) {
      console.warn("[queue] 저장된 작업을 읽지 못해 건너뛴다", error);
      return [];
    }
  });
};

/** 작업 목록을 파일(queue.json)에 저장하고 읽는다. */
export class QueueStore {
  readonly filePath: string;

  constructor(baseDir: string) {
    fs.mkdirSync(baseDir, { recursive: true });
    this.filePath = path.join(baseDir, QUEUE_FILE_NAME);
  }

  load(): StoredQueue {
    const empty = { jobs: [], paused: false };
    let content: string;
    try {
      content = fs.readFileSync(this.filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error("[queue] 저장된 목록을 읽지 못했다", error);
      }
      return empty;
    }
    try {
      return parseStoredQueue(JSON.parse(content));
    } catch (error) {
      // 깨진 파일은 덮어쓰지 않게 이름을 바꿔 둔다.
      console.error("[queue] 저장된 목록이 깨져 있다", error);
      fs.renameSync(this.filePath, `${this.filePath}.broken`);
      return empty;
    }
  }

  /** 임시 파일에 쓴 뒤 이름을 바꾼다. 쓰는 중에 꺼져도 이전 목록이 남는다. */
  save(queue: StoredQueue) {
    const tmp = `${this.filePath}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify({ version: FILE_VERSION, ...queue }, null, 2), "utf8");
      fs.renameSync(tmp, this.filePath);
    } catch (error) {
      // 저장하지 못해도 인코딩은 계속한다.
      console.error("[queue] 목록을 저장하지 못했다", error);
    }
  }
}
