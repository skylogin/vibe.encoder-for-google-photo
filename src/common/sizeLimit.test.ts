import { describe, expect, it } from "vitest";
import { isKeptOriginal, KEPT_ORIGINAL_MESSAGE, sizeLimitFor } from "./sizeLimit.js";

describe("sizeLimit", () => {
  it("한도는 원본의 95%다", () => {
    expect(sizeLimitFor(1000)).toBe(950);
    expect(sizeLimitFor(0)).toBe(0);
    expect(KEPT_ORIGINAL_MESSAGE).toContain("95%");
  });

  it("결과 종류로 원본 유지를 구분한다", () => {
    expect(isKeptOriginal({})).toBe(false);
    expect(isKeptOriginal({ result: { kind: "encoded", inputBytes: 10, outputBytes: 5 } })).toBe(false);
    expect(isKeptOriginal({ result: { kind: "kept-original", inputBytes: 10 } })).toBe(true);
  });
});
