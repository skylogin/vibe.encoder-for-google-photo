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

/** 인코딩할 영상 스트림의 특성. 읽지 못한 값은 없다. */
export interface VideoInfo {
  codec?: string;
  width?: number;
  height?: number;
  fps?: number;
  pixFmt?: string;
  /** 영상만의 비트레이트(bit/s). 오디오는 빼고 센다. */
  bitrate?: number;
  /** Dolby Vision 정보가 있는 영상인지. */
  dolbyVision: boolean;
}

export interface MediaInfo {
  durationMs?: number;
  color: ColorInfo;
  /** 영상 스트림이 없으면 없다. */
  video?: VideoInfo;
  /** 결과물에 담을 오디오의 크기(byte). 읽지 못한 트랙이 있으면 없다. */
  audioBytes?: number;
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

const positive = (value: unknown): number | undefined => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value ? value.toLowerCase() : undefined;

/** ffprobe의 "30000/1001" 같은 분수를 숫자로 바꾼다. "0/0"은 알 수 없음이다. */
export const parseFrameRate = (value: unknown): number | undefined => {
  if (typeof value !== "string") return undefined;
  const [num, den = "1"] = value.split("/");
  return positive(Number(num) / Number(den));
};

const parseVideoInfo = (stream: ProbeStream): VideoInfo => {
  const sideData = Array.isArray(stream.side_data_list) ? (stream.side_data_list as ProbeStream[]) : [];
  return {
    codec: text(stream.codec_name),
    width: positive(stream.width),
    height: positive(stream.height),
    // 아이폰 영상은 프레임 간격이 조금씩 다르다. 평균을 먼저 쓴다.
    fps: parseFrameRate(stream.avg_frame_rate) ?? parseFrameRate(stream.r_frame_rate),
    pixFmt: text(stream.pix_fmt),
    bitrate: positive(stream.bit_rate),
    dolbyVision: sideData.some((d) => /dovi|dolby vision/i.test(String(d.side_data_type)))
  };
};

/** 담을 오디오의 크기를 비트레이트로 계산한다. 하나라도 모르면 undefined다. */
const audioBytesOf = (
  streams: ProbeStream[],
  selection: StreamSelection,
  durationMs: number | undefined
): number | undefined => {
  let bytes = 0;
  for (const index of selection.audio) {
    const bitrate = positive(streams.find((s) => s.index === index)?.bit_rate);
    if (!bitrate || !durationMs) return undefined;
    bytes += (bitrate / 8) * (durationMs / 1000);
  }
  return Math.round(bytes);
};

/**
 * `ffprobe -of json` 결과에서 길이와 첫 영상 스트림의 특성을 꺼낸다.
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
  if (video?.codec_type === "video") info.video = parseVideoInfo(video);
  if (streams) {
    info.streams = streams;
    info.audioBytes = audioBytesOf(parsed.streams ?? [], streams, info.durationMs);
  }
  return info;
};

const PROBE_ARGS = [
  "-v",
  "error",
  "-show_entries",
  [
    "format=duration",
    "stream=index,codec_type,codec_name,codec_tag_string,color_primaries,color_transfer,color_space" +
      ",bit_rate,width,height,avg_frame_rate,r_frame_rate,pix_fmt",
    "stream_disposition=attached_pic",
    "stream_side_data=side_data_type"
  ].join(":"),
  "-of",
  "json"
];

/**
 * ffprobe를 비동기로 한 번 실행해 길이, 색 정보, 영상 특성을 읽는다.
 * main 프로세스를 막지 않는다. 실패하면 빈 정보를 돌려준다.
 */
export const probeMedia = async (
  ffmpegPath: string,
  inputPath: string,
  onWarn?: (message: string) => void,
  ffprobePath?: string
): Promise<MediaInfo> => {
  const stdout = await runFfprobe(ffmpegPath, ffprobePath, [...PROBE_ARGS, inputPath], onWarn);
  return stdout === undefined ? { color: {} } : parseProbeOutput(stdout);
};

const FRAME_DATA_ARGS = [
  "-v",
  "error",
  // V는 표지 그림을 뺀 영상이다.
  "-select_streams",
  "V:0",
  "-read_intervals",
  "%+#1",
  "-show_entries",
  "frame_side_data=side_data_type",
  "-of",
  "json"
];

/** 첫 프레임에 붙은 정보의 이름을 읽는다. 읽지 못하면 오류를 던진다. */
export const probeFrameData = async (
  ffmpegPath: string,
  inputPath: string,
  ffprobePath?: string
): Promise<string[]> => {
  const warnings: string[] = [];
  const stdout = await runFfprobe(ffmpegPath, ffprobePath, [...FRAME_DATA_ARGS, inputPath], (w) =>
    warnings.push(w)
  );
  if (stdout === undefined) throw new Error(warnings.join(" / "));
  const parsed = JSON.parse(stdout) as { frames?: Array<{ side_data_list?: ProbeStream[] }> };
  return (parsed.frames ?? []).flatMap((frame) =>
    (frame.side_data_list ?? []).map((data) => String(data.side_data_type))
  );
};

/** 쓸 수 있는 첫 ffprobe를 실행한다. 모두 실패하면 undefined다. */
const runFfprobe = async (
  ffmpegPath: string,
  ffprobePath: string | undefined,
  args: string[],
  onWarn?: (message: string) => void
): Promise<string | undefined> => {
  // 설정에 ffprobe 경로가 있으면 그것을 먼저 쓴다.
  const candidates = [
    ...new Set([...(ffprobePath ? [ffprobePath] : []), ffprobePathFor(ffmpegPath), "ffprobe"])
  ];
  for (const cmd of candidates) {
    try {
      const { stdout } = await execFileAsync(cmd, args, { maxBuffer: 1024 * 1024, timeout: 30_000 });
      return stdout;
    } catch (error) {
      onWarn?.(`[ffprobe] ${cmd} 실패: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return undefined;
};
