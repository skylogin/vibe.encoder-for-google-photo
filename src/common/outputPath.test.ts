import { describe, expect, it } from "vitest";
import { buildOutputPath, sanitizePostfix } from "./outputPath.js";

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

  it("이름이 점으로 시작하면 확장자가 없는 것으로 본다", () => {
    expect(buildOutputPath("/v/.mov", "_ffp")).toBe("/v/.mov_ffp");
  });

  it("postfix의 경로 구분자를 지워 main이 만들 경로와 같게 보인다", () => {
    expect(buildOutputPath("/v/a.mov", "_x/../y")).toBe("/v/a_x..y.mov");
    expect(sanitizePostfix("_a/b\\c\n")).toBe("_abc");
  });
});
