import type { VideoEncoder } from "../../common/types.js";
import { readVideoSampleEntry, type DolbyVisionConfig, type VideoSampleEntry } from "./mp4Boxes.js";

/**
 * 색 정보(HLG, PQ)와 따로 기록되는 HDR 정보.
 * - mastering, contentLight: HDR10 영상의 밝기 범위
 * - ambient: 아이폰 HLG 영상의 주변 밝기. 없으면 Apple 기기에서 지나치게 밝게 보인다.
 */
export type HdrTag = "mastering" | "contentLight" | "ambient";

export const HDR_TAG_LABEL: Record<HdrTag, string> = {
  mastering: "마스터링 밝기 정보",
  contentLight: "최대 밝기 정보",
  ambient: "주변 밝기 정보"
};

export interface HdrInfo {
  tags: ReadonlySet<HdrTag>;
  dolbyVision?: DolbyVisionConfig;
}

/** 파일 상자 이름과 ffprobe가 쓰는 이름. 둘 중 한 곳에만 있는 영상도 있다. */
const SOURCES: ReadonlyArray<[tag: HdrTag, box: string, frameData: string]> = [
  ["mastering", "mdcv", "mastering display metadata"],
  ["contentLight", "clli", "content light level metadata"],
  ["ambient", "amve", "ambient viewing environment"]
];

/** 파일 상자와 첫 프레임의 정보를 합친다. */
export const mergeHdrInfo = (entry: VideoSampleEntry | null, frameData: string[]): HdrInfo => {
  const names = new Set(frameData.map((name) => name.toLowerCase()));
  return {
    tags: new Set(
      SOURCES.filter(([, box, name]) => entry?.boxes.has(box) || names.has(name)).map(([tag]) => tag)
    ),
    dolbyVision: entry?.dolbyVision
  };
};

/** ffprobe로 첫 프레임을 읽는 함수. 프레임에 붙은 정보의 이름을 돌려준다. */
export type FrameDataReader = (filePath: string) => Promise<string[]>;

export const readHdrInfo = async (filePath: string, readFrameData: FrameDataReader): Promise<HdrInfo> => {
  const [entry, frameData] = await Promise.all([readVideoSampleEntry(filePath), readFrameData(filePath)]);
  return mergeHdrInfo(entry, frameData);
};

/** 원본에 있던 정보 중 결과물에 없는 것. */
export const lostHdrTags = (source: HdrInfo, output: HdrInfo): HdrTag[] =>
  [...source.tags].filter((tag) => !output.tags.has(tag));

/** 조사까지 붙인 기본 화면 이름. */
const BASE_LAYER_LABEL: Record<number, string> = {
  1: "HDR10으로",
  2: "SDR로",
  4: "HLG로",
  6: "HDR10으로"
};

/**
 * Dolby Vision을 빼면 남는 기본 화면이 있는지 본다.
 * 프로필 5처럼 기본 화면이 없으면 다시 인코딩한 영상의 색이 틀어진다.
 */
export const canDropDolbyVision = (config: DolbyVisionConfig): boolean =>
  config.profile !== 5 && config.compatibility !== 0;

export const dolbyVisionDroppedMessage = (config: DolbyVisionConfig): string =>
  `Dolby Vision 정보는 빠지고 ${BASE_LAYER_LABEL[config.compatibility] ?? "기본 화면으로"} 저장했습니다`;

export const NO_BASE_LAYER_MESSAGE =
  "이 Dolby Vision 영상은 다시 인코딩하면 색이 틀어져서 인코딩하지 않았습니다";

const labelsOf = (tags: Iterable<HdrTag>) => [...tags].map((tag) => HDR_TAG_LABEL[tag]).join(", ");

/** 짧게 인코딩해 보니 정보가 남지 않을 때. 무엇을 바꾸면 되는지 함께 알린다. */
export const cannotKeepHdrMessage = (lost: HdrTag[], encoder: VideoEncoder | undefined): string => {
  const what = `HDR ${labelsOf(lost)}를 남기지 못합니다`;
  return encoder === "hevc_videotoolbox"
    ? `VideoToolbox는 이 영상의 ${what}. 옵션에서 인코더를 libx265로 바꾼 뒤 다시 넣어 주세요`
    : `지금 설치된 ffmpeg는 ${what}. ffmpeg를 최신 버전으로 업데이트한 뒤 다시 넣어 주세요`;
};

/** 다 인코딩한 결과물에서 정보가 빠졌을 때. */
export const lostHdrMessage = (lost: HdrTag[]): string =>
  `결과물에 HDR ${labelsOf(lost)}가 없어서 새 파일을 만들지 않았습니다`;

/** 로그에 남길 한 줄. 예: 주변 밝기 정보, Dolby Vision 8.4 */
export const describeHdr = (info: HdrInfo): string =>
  [
    ...[...info.tags].map((tag) => HDR_TAG_LABEL[tag]),
    ...(info.dolbyVision ? [`Dolby Vision ${info.dolbyVision.profile}.${info.dolbyVision.compatibility}`] : [])
  ].join(", ") || "추가 정보 없음";
