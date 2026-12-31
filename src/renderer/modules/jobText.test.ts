import { describe, expect, it } from "vitest";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { KEPT_ORIGINAL_MESSAGE } from "../../common/sizeLimit.js";
import { isClearable, pausedTextOf, planTextOf, STATE_LABEL } from "./jobText.js";

const encodeOptions = { ...DEFAULT_ENCODE_OPTIONS };
const plan = {
  action: "encode" as const,
  reason: "원본의 71%로 예상",
  candidate: { order: 3, label: "절약 설정(CRF 26)", overrides: { crf: 26 } }
};

describe("STATE_LABEL", () => {
  it("모든 상태를 한글로 보인다", () => {
    Object.values(STATE_LABEL).forEach((label) => expect(label).toMatch(/^[가-힣 ]+$/));
  });
});

describe("isClearable", () => {
  it("완료와 취소만 한 번에 지우고, 실패와 진행 중인 작업은 남긴다", () => {
    expect(isClearable({ state: "done" })).toBe(true);
    expect(isClearable({ state: "canceled" })).toBe(true);
    expect(isClearable({ state: "failed" })).toBe(false);
    expect(isClearable({ state: "canceling" })).toBe(false);
    expect(isClearable({ state: "queued" })).toBe(false);
  });
});

describe("pausedTextOf", () => {
  it("진행 중인 영상이 있으면 끝까지 한다고 알린다", () => {
    expect(pausedTextOf(true)).toContain("끝까지");
    expect(pausedTextOf(false)).not.toContain("끝까지");
  });
});

describe("planTextOf", () => {
  it("고른 명령과 예상 크기를 보인다", () => {
    expect(planTextOf({ state: "running", encodeOptions, plan })).toBe(
      "절약 설정(CRF 26) · 원본의 71%로 예상"
    );
  });

  it("원본을 유지한 이유를 보인다. 이유가 없으면 한도를 넘은 것이다", () => {
    const kept = (reason?: string) => ({
      state: "done" as const,
      encodeOptions,
      result: { kind: "kept-original" as const, inputBytes: 1, reason }
    });
    expect(planTextOf(kept("너무 작음"))).toBe("너무 작음");
    expect(planTextOf(kept())).toBe(KEPT_ORIGINAL_MESSAGE);
  });

  it("앱이 꺼져서 다시 하는 작업을 알린다", () => {
    expect(planTextOf({ state: "queued", encodeOptions, interrupted: true })).toContain("처음부터");
  });

  it("수동 모드와 대기 중에는 보이지 않는다", () => {
    expect(
      planTextOf({ state: "running", encodeOptions: { ...encodeOptions, mode: "manual" }, plan })
    ).toBeNull();
    expect(planTextOf({ state: "queued", encodeOptions })).toBeNull();
    expect(planTextOf({ state: "analyzing", encodeOptions })).toContain("시험");
  });
});
