import { describe, expect, it } from "vitest";
import { buildOutputPath } from "./outputPath.js";

describe("buildOutputPath", () => {
  it("확장자 앞에 postfix를 붙인다", () => {
    expect(buildOutputPath("/Users/cj/IMG_0001.MOV", "_ffp")).toBe("/Users/cj/IMG_0001_ffp.MOV");
  });

  it("확장자가 없으면 끝에 붙인다", () => {
    expect(buildOutputPath("/Users/cj/clip", "_ffp")).toBe("/Users/cj/clip_ffp");
  });

  it("폴더 이름의 점을 확장자로 보지 않는다", () => {
    expect(buildOutputPath("/Users/cj/my.videos/clip", "_ffp")).toBe("/Users/cj/my.videos/clip_ffp");
  });

  it("Windows 경로도 처리한다", () => {
    expect(buildOutputPath("C:\\v.d\\a.mp4", "_x")).toBe("C:\\v.d\\a_x.mp4");
  });
});
