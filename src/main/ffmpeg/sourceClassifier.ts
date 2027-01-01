import type { MediaInfo } from "./mediaProbe.js";

/** HEVC는 같은 화질을 더 적은 비트로 담는다. H.264와 맞추려고 곱한다. */
const HEVC_BPP_FACTOR = 1.5;

export type DynamicRange = "SDR" | "HLG" | "HDR10";

export const dynamicRangeOf = (media: MediaInfo): DynamicRange => {
  if (media.color.transfer === "arib-std-b67") return "HLG";
  if (media.color.transfer === "smpte2084") return "HDR10";
  return "SDR";
};

export const isHdr = (media: MediaInfo): boolean =>
  dynamicRangeOf(media) !== "SDR" || media.video?.dolbyVision === true;

/** H.264 기준으로 맞춘 픽셀당 비트. 로그에만 쓴다. 노이즈가 많으면 값이 커도 줄지 않아서 판단에 쓰지 않는다. */
export const bitsPerPixel = (media: MediaInfo): number | undefined => {
  const { bitrate, width, height, fps, codec } = media.video ?? {};
  if (!bitrate || !width || !height || !fps) return undefined;
  const bpp = bitrate / (width * height * fps);
  return codec === "hevc" ? bpp * HEVC_BPP_FACTOR : bpp;
};

/** 로그에 남길 한 줄. 예: hevc 3840x2160 30fps 22.7Mbps bpp=0.137 HLG */
export const describeSource = (media: MediaInfo): string => {
  const v = media.video;
  const bpp = bitsPerPixel(media);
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
