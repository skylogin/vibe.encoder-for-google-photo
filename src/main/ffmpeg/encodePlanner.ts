import type { EncodeCandidate, EncodeOptions, EncodePlan } from "../../common/types.js";
import { DEFAULT_MIN_SAVING_PERCENT } from "../../common/defaults.js";
import type { MediaInfo } from "./mediaProbe.js";
import { applyCandidate, buildCandidates } from "./encodeCandidates.js";
import {
  estimateVideoBytes,
  samplePresetFor,
  sampleSegments,
  type SampleSegment
} from "./sizePredictor.js";
import { classifySource, describeSource, isHdr } from "./sourceClassifier.js";

/** 구간 하나를 시험 인코딩하고 프레임 크기(byte) 목록을 돌려준다. segment가 없으면 전체다. */
export type Sampler = (options: EncodeOptions, segment?: SampleSegment) => Promise<number[]>;

export interface PlanInput {
  options: EncodeOptions;
  media: MediaInfo;
  inputBytes: number;
  sample: Sampler;
  /** 취소하면 다음 시험을 시작하지 않고 오류를 던진다. */
  signal: AbortSignal;
  log: (message: string) => void;
}

const toPercent = (bytes: number, inputBytes: number) => Math.round((bytes / inputBytes) * 100);

/** 오디오 크기. 비트레이트를 모르면 파일에서 영상을 뺀 나머지로 본다. */
const audioBytesFor = (media: MediaInfo, inputBytes: number): number => {
  if (media.audioBytes !== undefined) return media.audioBytes;
  if (!media.video?.bitrate || !media.durationMs) return 0;
  const videoBytes = (media.video.bitrate / 8) * (media.durationMs / 1000);
  return Math.max(0, inputBytes - videoBytes);
};

const predictVideoBytes = async (
  input: PlanInput,
  candidate: EncodeCandidate,
  durationMs: number
): Promise<number> => {
  const options = applyCandidate(input.options, candidate);
  const { preset, factor } = samplePresetFor(options);
  const segments = sampleSegments(durationMs);
  const packets: number[][] = [];
  for (const segment of segments ?? [undefined]) {
    input.signal.throwIfAborted();
    packets.push(await input.sample({ ...options, preset }, segment));
  }
  return estimateVideoBytes({ segments, packets, durationMs, factor, x265Params: options.x265Params });
};

/**
 * 영상 하나를 어떤 명령으로 인코딩할지, 원본을 유지할지 정한다.
 * 1. 비트를 많이 쓴 영상은 시험하지 않고 지금 설정으로 인코딩한다.
 * 2. 나머지는 후보를 화질이 높은 순서로 시험해 목표 크기에 맞는 첫 후보를 쓴다.
 * 3. 맞는 후보가 없으면 원본을 유지한다.
 * 시험이 실패하면 지금 설정으로 인코딩한다. 그래도 결과물 한도가 커진 파일을 막는다.
 */
export const planEncode = async (input: PlanInput): Promise<EncodePlan> => {
  const { options, media, inputBytes, signal, log } = input;
  const { kind, bpp } = classifySource(media, options);
  log(`[analyze] ${describeSource(media, bpp)}`);

  const candidates = buildCandidates(options, isHdr(media));
  const current = candidates[0] as EncodeCandidate;
  const useCurrent = (reason: string): EncodePlan => {
    log(`[plan] ${current.label}: ${reason}`);
    return { action: "encode", reason, candidate: current };
  };

  if ((options.mode ?? "auto") === "manual") return useCurrent("수동 모드");
  if (kind === "direct") return useCurrent("비트레이트가 높아 시험 없이 인코딩");
  const { durationMs } = media;
  if (!durationMs) return useCurrent("영상 길이를 읽지 못해 시험 없이 인코딩");

  const minSaving = options.minSavingPercent ?? DEFAULT_MIN_SAVING_PERCENT;
  const targetBytes = inputBytes * (1 - minSaving / 100);
  const audioBytes = audioBytesFor(media, inputBytes);
  let smallest = Infinity;
  try {
    for (const candidate of candidates) {
      const predictedBytes = Math.round(
        (await predictVideoBytes(input, candidate, durationMs)) + audioBytes
      );
      smallest = Math.min(smallest, predictedBytes);
      const percent = toPercent(predictedBytes, inputBytes);
      const fits = predictedBytes <= targetBytes;
      log(`[predict] 후보 ${candidate.order} ${candidate.label}: 예상 ${percent}%${fits ? " -> 선택" : ""}`);
      if (fits) {
        return {
          action: "encode",
          reason: `원본의 ${percent}%로 예상`,
          candidate,
          predictedBytes
        };
      }
    }
  } catch (error) {
    if (signal.aborted) throw error;
    log(`[predict] 시험 실패: ${error instanceof Error ? error.message : String(error)}`);
    return useCurrent("시험 인코딩이 실패해 지금 설정으로 인코딩");
  }
  const reason = `가장 작게 만들어도 원본의 ${toPercent(smallest, inputBytes)}%로 예상되어, 최소 절약 비율 ${minSaving}%에 못 미칩니다`;
  log(`[plan] 원본 유지: ${reason}`);
  return { action: "keep", reason, predictedBytes: smallest };
};
