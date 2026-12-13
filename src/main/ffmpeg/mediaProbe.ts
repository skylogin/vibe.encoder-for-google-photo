import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface ColorInfo {
  primaries?: string;
  transfer?: string;
  space?: string;
}

export interface MediaInfo {
  durationMs?: number;
  color: ColorInfo;
}

/**
 * ffmpeg 경로에서 같은 폴더의 ffprobe 경로를 만든다.
 * 파일 이름만 바꾸므로 "/opt/ffmpeg/bin/ffmpeg" 같은 폴더 이름은 건드리지 않는다.
 */
export const ffprobePathFor = (ffmpegPath: string): string => {
  const dir = path.dirname(ffmpegPath);
  const name = path.basename(ffmpegPath);
  const probeName = /ffmpeg/i.test(name) ? name.replace(/ffmpeg/i, "ffprobe") : "ffprobe";
  return dir === "." && !ffmpegPath.includes(path.sep) ? probeName : path.join(dir, probeName);
};

// ffprobe가 "알 수 없음"으로 돌려주는 값은 넘기지 않는다.
const UNKNOWN = new Set(["unknown", "unspecified", "reserved", "reserved0", "n/a", ""]);
const SAFE_VALUE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

const cleanColor = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const v = value.trim().toLowerCase();
  if (UNKNOWN.has(v) || !SAFE_VALUE.test(v)) return undefined;
  return v;
};

/**
 * `ffprobe -of json` 결과에서 길이와 첫 영상 스트림의 색 정보를 꺼낸다.
 */
export const parseProbeOutput = (raw: string): MediaInfo => {
  let parsed: {
    format?: { duration?: string };
    streams?: Array<Record<string, unknown>>;
  };
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { color: {} };
  }
  const durSec = Number(parsed.format?.duration);
  const video = parsed.streams?.find((s) => s.codec_type === "video") ?? parsed.streams?.[0];
  return {
    durationMs: Number.isFinite(durSec) && durSec > 0 ? Math.round(durSec * 1000) : undefined,
    color: {
      primaries: cleanColor(video?.color_primaries),
      transfer: cleanColor(video?.color_transfer),
      space: cleanColor(video?.color_space)
    }
  };
};

const PROBE_ARGS = [
  "-v",
  "error",
  "-select_streams",
  "v:0",
  "-show_entries",
  "format=duration:stream=codec_type,color_primaries,color_transfer,color_space",
  "-of",
  "json"
];

/**
 * ffprobe를 비동기로 한 번 실행해 길이와 색 정보를 읽는다.
 * main 프로세스를 막지 않는다. 실패하면 빈 정보를 돌려준다.
 */
export const probeMedia = async (
  ffmpegPath: string,
  inputPath: string,
  onWarn?: (message: string) => void,
  ffprobePath?: string
): Promise<MediaInfo> => {
  // 설정에 ffprobe 경로가 있으면 그것을 먼저 쓴다.
  const candidates = [
    ...new Set([...(ffprobePath ? [ffprobePath] : []), ffprobePathFor(ffmpegPath), "ffprobe"])
  ];
  for (const cmd of candidates) {
    try {
      const { stdout } = await execFileAsync(cmd, [...PROBE_ARGS, inputPath], {
        maxBuffer: 1024 * 1024,
        timeout: 30_000
      });
      return parseProbeOutput(stdout);
    } catch (error) {
      onWarn?.(`[ffprobe] ${cmd} 실패: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { color: {} };
};
