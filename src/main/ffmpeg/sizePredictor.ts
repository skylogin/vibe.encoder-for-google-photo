import type { EncodeOptions } from "../../common/types.js";
import { X265_PRESETS } from "../../common/defaults.js";

/** 시험할 구간. 시간은 초다. */
export interface SampleSegment {
  start: number;
  length: number;
}

const SEGMENT_COUNT = 5;
const SEGMENT_SECONDS = 2;
/** 이보다 짧은 영상은 전체를 시험한다. */
const WHOLE_SAMPLE_SECONDS = 15;

/** 시험에 쓰는 빠른 preset. */
const SAMPLE_PRESET = "medium";
/**
 * veryslow의 결과는 medium보다 1.06~1.28배 컸다(영상 10개, 중앙값 1.13).
 * slow도 1.07~1.38배로 비슷했다(영상 4개, 중앙값 1.17).
 */
const SLOW_PRESET_FACTOR = 1.15;
/** x265가 키프레임을 넣는 최대 간격(프레임). x265 기본값이다. */
const DEFAULT_KEYINT = 250;

/**
 * 시험할 구간을 정한다. 전체를 시험하면 undefined를 돌려준다.
 * 5개를 영상 전체에 고르게 둔다. 3개만 쓰면 예측 오차가 32%까지 커졌다.
 */
export const sampleSegments = (durationMs: number): SampleSegment[] | undefined => {
  const seconds = durationMs / 1000;
  if (seconds <= WHOLE_SAMPLE_SECONDS) return undefined;
  return Array.from({ length: SEGMENT_COUNT }, (_, i) => ({
    start: Number((((i + 0.5) / SEGMENT_COUNT) * seconds - SEGMENT_SECONDS / 2).toFixed(3)),
    length: SEGMENT_SECONDS
  }));
};

/**
 * 시험용 preset과 크기 보정값을 정한다.
 * medium보다 느린 preset은 medium으로 시험하고 보정한다. 나머지는 그대로 시험한다.
 */
export const samplePresetFor = (
  options: Pick<EncodeOptions, "encoder" | "preset">
): { preset: string; factor: number } => {
  const presets: readonly string[] = X265_PRESETS;
  const slower =
    options.encoder !== "hevc_videotoolbox" &&
    presets.indexOf(options.preset) > presets.indexOf(SAMPLE_PRESET);
  return slower
    ? { preset: SAMPLE_PRESET, factor: SLOW_PRESET_FACTOR }
    : { preset: options.preset, factor: 1 };
};

const keyintOf = (x265Params: string): number => {
  const n = Number(/(?:^|:)keyint=(\d+)/.exec(x265Params)?.[1]);
  return n > 0 ? n : DEFAULT_KEYINT;
};

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/**
 * 시험 결과(구간마다 프레임 크기 목록)로 전체 영상 크기(byte)를 추정한다.
 * 구간마다 큰 첫 프레임이 들어가서 그대로 늘리면 너무 크게 나온다.
 * 첫 프레임은 따로 계산해 키프레임 간격마다 하나씩만 더한다.
 */
export const estimateVideoBytes = (input: {
  /** segments가 없으면 영상 전체를 한 번 시험한 것이다. */
  segments: SampleSegment[] | undefined;
  packets: number[][];
  durationMs: number;
  factor: number;
  x265Params?: string;
}): number => {
  const { segments, durationMs, factor } = input;
  const packets = input.packets.filter((p) => p.length > 0);
  if (packets.length === 0) throw new Error("시험 인코딩에서 프레임을 얻지 못했습니다");
  if (!segments) return Math.round(sum(packets.flat()) * factor);

  const frameCount = packets.flat().length;
  // 끝부분에 프레임이 없는 구간은 시간에서도 뺀다.
  const seconds = sum(segments.filter((_, i) => input.packets[i]?.length).map((s) => s.length));
  const totalFrames = (frameCount / seconds) * (durationMs / 1000);
  const rest = packets.flatMap((p) => p.slice(1));
  const firstMean = sum(packets.map((p) => p[0] ?? 0)) / packets.length;
  const restMean = rest.length ? sum(rest) / rest.length : firstMean;
  const keyframes = Math.min(totalFrames, Math.ceil(totalFrames / keyintOf(input.x265Params ?? "")));
  return Math.round((keyframes * firstMean + (totalFrames - keyframes) * restMean) * factor);
};
