import { describe, expect, it } from "vitest";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { applyCandidate, buildCandidates, toSavingParams } from "./encodeCandidates.js";

const SAVING_PARAMS =
  "bframes=8:ref=6:rc-lookahead=60:aq-mode=2:aq-strength=1.0:psy-rd=2.0:psy-rdoq=0:rd=4.0";

describe("toSavingParams", () => {
  it("세 값만 낮추고 나머지는 그대로 둔다", () => {
    expect(toSavingParams(DEFAULT_ENCODE_OPTIONS.x265Params)).toBe(SAVING_PARAMS);
  });

  it("이미 더 낮은 값은 올리지 않는다", () => {
    const params = "aq-mode=1:aq-strength=0.6:psy-rdoq=0:no-sao";
    expect(toSavingParams(params)).toBe(params);
  });

  it("params가 비어 있으면 psy-rdoq만 끈다", () => {
    expect(toSavingParams("")).toBe("psy-rdoq=0");
  });
});

describe("buildCandidates", () => {
  it("SDR은 지금 설정, 절약 params, CRF +2 순서다", () => {
    const candidates = buildCandidates(DEFAULT_ENCODE_OPTIONS, false);
    expect(candidates.map((c) => c.overrides)).toEqual([
      {},
      { x265Params: SAVING_PARAMS },
      { x265Params: SAVING_PARAMS, crf: 26 }
    ]);
    expect(candidates.map((c) => c.order)).toEqual([1, 2, 3]);
  });

  it("CRF는 26보다 높이지 않는다", () => {
    const crfs = (crf: number) =>
      buildCandidates({ ...DEFAULT_ENCODE_OPTIONS, crf }, false).map((c) => c.overrides.crf);
    expect(crfs(25)).toEqual([undefined, undefined, 26]);
    expect(crfs(26)).toEqual([undefined, undefined]);
    expect(crfs(30)).toEqual([undefined, undefined]);
  });

  it("HDR은 지금 설정만 시험한다", () => {
    expect(buildCandidates(DEFAULT_ENCODE_OPTIONS, true)).toHaveLength(1);
    expect(
      buildCandidates({ ...DEFAULT_ENCODE_OPTIONS, encoder: "hevc_videotoolbox" }, true)
    ).toHaveLength(1);
  });

  it("VideoToolbox는 품질을 10 낮추고 55보다 내리지 않는다", () => {
    const qualities = (vtQuality: number) =>
      buildCandidates(
        { ...DEFAULT_ENCODE_OPTIONS, encoder: "hevc_videotoolbox", vtQuality },
        false
      ).map((c) => c.overrides.vtQuality);
    expect(qualities(80)).toEqual([undefined, 70]);
    expect(qualities(65)).toEqual([undefined, 55]);
    expect(qualities(60)).toEqual([undefined, 55]);
    expect(qualities(50)).toEqual([undefined]);
  });
});

describe("applyCandidate", () => {
  it("후보의 값만 덮어쓴다", () => {
    const [, , third] = buildCandidates(DEFAULT_ENCODE_OPTIONS, false);
    expect(applyCandidate(DEFAULT_ENCODE_OPTIONS, third)).toEqual({
      ...DEFAULT_ENCODE_OPTIONS,
      crf: 26,
      x265Params: SAVING_PARAMS
    });
  });
});
