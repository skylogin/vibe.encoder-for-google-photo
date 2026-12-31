import type { EncodeOptions } from "../../common/types.js";
import type { MediaInfo } from "./mediaProbe.js";

/**
 * 픽셀당 비트(bpp)가 이 값 이상이면 시험하지 않고 바로 인코딩한다(libx265, CRF 24 기준).
 * 공개 샘플에서는 0.15부터 모두 절반 이하로 줄었다. 하지만 노이즈가 많은 영상은 0.18에서도
 * 줄지 않았다. 시험은 인코딩보다 훨씬 짧으므로 여유를 두어 헛된 인코딩을 피한다.
 */
export const DIRECT_ENCODE_BPP = 0.3;

/** DIRECT_ENCODE_BPP를 잰 CRF. 이보다 화질을 높이면 결과가 더 크므로 시험해야 한다. */
const MEASURED_CRF = 24;

/** HEVC는 같은 화질을 더 적은 비트로 담는다. H.264와 맞추려고 곱한다. */
const HEVC_BPP_FACTOR = 1.5;

/** HEVC만큼 또는 더 잘 압축하는 코덱. 기준을 재지 않아서 항상 시험한다. */
const UNMEASURED_CODECS = new Set(["av1", "vp9", "vvc"]);

export type DynamicRange = "SDR" | "HLG" | "HDR10";

export interface SourceClass {
  /** direct: 바로 인코딩한다. sample: 짧게 시험한다. */
  kind: "direct" | "sample";
  /** H.264 기준으로 맞춘 픽셀당 비트. 비트레이트, 크기, fps 중 하나라도 모르면 없다. */
  bpp?: number;
}

export const dynamicRangeOf = (media: MediaInfo): DynamicRange => {
  if (media.color.transfer === "arib-std-b67") return "HLG";
  if (media.color.transfer === "smpte2084") return "HDR10";
  return "SDR";
};

export const isHdr = (media: MediaInfo): boolean =>
  dynamicRangeOf(media) !== "SDR" || media.video?.dolbyVision === true;

export const bitsPerPixel = (media: MediaInfo): number | undefined => {
  const { bitrate, width, height, fps, codec } = media.video ?? {};
  if (!bitrate || !width || !height || !fps) return undefined;
  const bpp = bitrate / (width * height * fps);
  return codec === "hevc" ? bpp * HEVC_BPP_FACTOR : bpp;
};

/** 원본의 특성만 보고 바로 인코딩할지, 시험이 필요한지 정한다. */
export const classifySource = (
  media: MediaInfo,
  options: Pick<EncodeOptions, "crf" | "encoder">
): SourceClass => {
  const bpp = bitsPerPixel(media);
  const measured =
    (options.encoder ?? "libx265") === "libx265" &&
    options.crf >= MEASURED_CRF &&
    !UNMEASURED_CODECS.has(media.video?.codec ?? "");
  return { kind: measured && bpp !== undefined && bpp >= DIRECT_ENCODE_BPP ? "direct" : "sample", bpp };
};

/** 로그에 남길 한 줄. 예: hevc 3840x2160 30fps 22.7Mbps bpp=0.137 HLG */
export const describeSource = (media: MediaInfo, bpp: number | undefined): string => {
  const v = media.video;
  return [
    v?.codec ?? "코덱 모름",
    v?.width && v.height ? `${v.width}x${v.height}` : "해상도 모름",
    v?.fps ? `${Number(v.fps.toFixed(2))}fps` : "fps 모름",
    v?.bitrate ? `${(v.bitrate / 1_000_000).toFixed(1)}Mbps` : "비트레이트 모름",
    `bpp=${bpp?.toFixed(3) ?? "-"}`,
    dynamicRangeOf(media),
    ...(v?.dolbyVision ? ["Dolby Vision"] : [])
  ].join(" ");
};
