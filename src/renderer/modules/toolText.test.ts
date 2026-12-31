import { describe, expect, it } from "vitest";
import { missingToolsText } from "./toolText.js";

describe("missingToolsText", () => {
  it("모두 있으면 보이지 않는다", () => {
    expect(missingToolsText([])).toBeNull();
  });

  it("ffprobe는 ffmpeg 설치로 안내한다", () => {
    expect(missingToolsText(["ffmpeg", "ffprobe", "exiftool"])).toContain("brew install ffmpeg exiftool 명령");
    expect(missingToolsText(["ffprobe"])).toContain("brew install ffmpeg 명령");
  });
});
