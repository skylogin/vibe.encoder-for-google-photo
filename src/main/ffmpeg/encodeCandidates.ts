import type { EncodeCandidate, EncodeOptions } from "../../common/types.js";
import { DEFAULT_VT_QUALITY } from "../../common/defaults.js";

/** 자동으로 화질을 낮출 때 넘지 않는 CRF. */
export const MAX_AUTO_CRF = 26;
const CRF_STEP = 2;

/** 자동으로 화질을 낮출 때 내려가지 않는 VideoToolbox 품질. Mac에서 아직 재지 않은 값이다. */
export const MIN_AUTO_VT_QUALITY = 55;
const VT_QUALITY_STEP = 10;

type Param = [key: string, value?: string];

const parseParams = (params: string): Param[] =>
  params
    .split(":")
    .filter(Boolean)
    .map((part) => {
      const eq = part.indexOf("=");
      return eq === -1 ? [part] : [part.slice(0, eq), part.slice(eq + 1)];
    });

/**
 * x265-params에서 비트를 많이 쓰는 세 값만 낮춘다. 나머지는 그대로 둔다.
 * 사용자가 이미 더 낮게 정한 값은 올리지 않는다.
 * 같은 CRF에서 12~44% 작아졌다(커지던 공개 샘플 4개).
 */
export const toSavingParams = (params: string): string => {
  const list = parseParams(params).map(([key, value]): Param => {
    const n = Number(value);
    if (key === "aq-mode" && n > 2) return [key, "2"];
    if (key === "aq-strength" && n > 1) return [key, "1.0"];
    if (key === "psy-rdoq" && n > 0) return [key, "0"];
    return [key, value];
  });
  // 값이 없으면 veryslow 같은 느린 preset이 psy-rdoq를 1로 켠다.
  if (!list.some(([key]) => key === "psy-rdoq")) list.push(["psy-rdoq", "0"]);
  return list.map(([key, value]) => (value === undefined ? key : `${key}=${value}`)).join(":");
};

/**
 * 시험할 명령 후보를 화질이 높은 순서로 만든다. 첫 후보는 항상 지금 설정이다.
 * 화질을 양보하는 후보는 SDR에서만 재었으므로 HDR에는 쓰지 않는다.
 */
export const buildCandidates = (options: EncodeOptions, hdr: boolean): EncodeCandidate[] => {
  if (options.encoder === "hevc_videotoolbox") {
    const quality = options.vtQuality ?? DEFAULT_VT_QUALITY;
    const lower = Math.max(quality - VT_QUALITY_STEP, MIN_AUTO_VT_QUALITY);
    const first: EncodeCandidate = { order: 1, label: `지금 설정(품질 ${quality})`, overrides: {} };
    if (hdr || lower >= quality) return [first];
    return [first, { order: 2, label: `품질 ${lower}`, overrides: { vtQuality: lower } }];
  }

  const candidates: EncodeCandidate[] = [
    { order: 1, label: `지금 설정(CRF ${options.crf})`, overrides: {} }
  ];
  if (hdr) return candidates;

  const x265Params = toSavingParams(options.x265Params);
  if (x265Params !== options.x265Params) {
    candidates.push({
      order: candidates.length + 1,
      label: `절약 설정(CRF ${options.crf})`,
      overrides: { x265Params }
    });
  }
  const crf = Math.min(options.crf + CRF_STEP, MAX_AUTO_CRF);
  if (crf > options.crf) {
    candidates.push({
      order: candidates.length + 1,
      label: `절약 설정(CRF ${crf})`,
      overrides: { x265Params, crf }
    });
  }
  return candidates;
};

/** 후보의 값을 옵션에 덮어쓴다. */
export const applyCandidate = (
  options: EncodeOptions,
  candidate: EncodeCandidate | undefined
): EncodeOptions => ({ ...options, ...candidate?.overrides });
