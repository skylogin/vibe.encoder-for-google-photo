import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface ColorInfo {
  primaries?: string;
  transfer?: string;
  space?: string;
}

/** 출력에 담을 스트림. 값은 ffprobe의 스트림 index다. */
export interface StreamSelection {
  video: number;
  audio: number[];
  /** 담지 않는 스트림과 그 이유. 로그에 남긴다. */
  skipped: string[];
}

export interface MediaInfo {
  durationMs?: number;
  color: ColorInfo;
  /** 스트림 정보를 읽지 못하면 없다. 그때는 예전처럼 전체를 담는다. */
  streams?: StreamSelection;
}

/** ffprobe가 코덱을 모를 때 돌려주는 이름. 이런 오디오는 복사하면 실패할 수 있다. */
const UNKNOWN_CODECS = new Set(["", "none", "unknown"]);

type ProbeStream = Record<string, unknown>;

const isAttachedPic = (s: ProbeStream) => {
  const disposition = s.disposition as Record<string, unknown> | undefined;
  return disposition?.attached_pic === 1;
};

/**
 * 출력에 담을 스트림을 고른다.
 * - 영상: 첫 번째 영상 스트림 하나(표지 그림 제외). 이 스트림만 인코딩한다.
 * - 오디오: ffmpeg가 아는 코덱만 복사한다. 아이폰 16의 공간 음향(APAC)처럼
 *   ffmpeg가 모르는 트랙은 복사하다 실패할 수 있어서 뺀다.
 * - 그 밖의 스트림(데이터, 자막, 추가 영상)은 담지 않는다.
 */
export const selectStreams = (streams: ProbeStream[] | undefined): StreamSelection | undefined => {
  if (!streams || streams.length === 0) return undefined;
  const indexOf = (s: ProbeStream) => (typeof s.index === "number" ? s.index : undefined);
  const video = streams.find((s) => s.codec_type === "video" && !isAttachedPic(s));
  const videoIndex = video ? indexOf(video) : undefined;
  if (videoIndex === undefined) return undefined;

  const audio: number[] = [];
  const skipped: string[] = [];
  streams.forEach((s) => {
    const index = indexOf(s);
    if (index === undefined || index === videoIndex) return;
    const codec = typeof s.codec_name === "string" ? s.codec_name : "";
    const tag = typeof s.codec_tag_string === "string" ? s.codec_tag_string : "";
    const label = `#${index} ${String(s.codec_type ?? "?")} ${codec || tag || "?"}`;
    if (s.codec_type === "audio") {
      if (UNKNOWN_CODECS.has(codec.toLowerCase())) skipped.push(`${label} (ffmpeg가 모르는 오디오 코덱)`);
      else audio.push(index);
      return;
    }
    if (s.codec_type === "data") return; // 예전에도 담지 않았다. 로그도 남기지 않는다.
    skipped.push(`${label} (영상 1개와 오디오만 담음)`);
  });
  return { video: videoIndex, audio, skipped };
};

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
  const streams = selectStreams(parsed.streams);
  const video =
    parsed.streams?.find((s) => s.index === streams?.video) ??
    parsed.streams?.find((s) => s.codec_type === "video") ??
    parsed.streams?.[0];
  const info: MediaInfo = {
    durationMs: Number.isFinite(durSec) && durSec > 0 ? Math.round(durSec * 1000) : undefined,
    color: {
      primaries: cleanColor(video?.color_primaries),
      transfer: cleanColor(video?.color_transfer),
      space: cleanColor(video?.color_space)
    }
  };
  if (streams) info.streams = streams;
  return info;
};

const PROBE_ARGS = [
  "-v",
  "error",
  "-show_entries",
  "format=duration:stream=index,codec_type,codec_name,codec_tag_string,color_primaries,color_transfer,color_space:stream_disposition=attached_pic",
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
