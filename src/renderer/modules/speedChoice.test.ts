import { describe, expect, it } from "vitest";
import { DEFAULT_ENCODE_OPTIONS, X265_PRESETS } from "../../common/defaults.js";
import { SPEED_PRESETS, speedChoiceOf } from "./speedChoice.js";

describe("speedChoiceOf", () => {
  it("기본값은 용량 우선이고, 두 값이 아니면 직접 고른 것으로 본다", () => {
    expect(speedChoiceOf(DEFAULT_ENCODE_OPTIONS.preset)).toBe("small");
    expect(speedChoiceOf("slow")).toBe("fast");
    expect(speedChoiceOf("medium")).toBe("custom");
  });

  it("고를 수 있는 값은 모두 x265 preset이다", () => {
    Object.values(SPEED_PRESETS).forEach((preset) => {
      expect(X265_PRESETS as readonly string[]).toContain(preset);
    });
  });
});
