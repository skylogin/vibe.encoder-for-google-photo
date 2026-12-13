import { describe, expect, it } from "vitest";
import { isSamePath, resolveOutputPath, sanitizePostfix, tempPathFor } from "./outputPaths.js";

const none = () => false;

describe("resolveOutputPath", () => {
  it("postfix를 확장자 앞에 붙인다", () => {
    expect(
      resolveOutputPath({ inputPath: "/v/IMG_1.MOV", postfix: "_ffp", exists: none, platform: "linux" })
    ).toBe("/v/IMG_1_ffp.MOV");
  });

  it("postfix가 비어 있어도 원본 경로를 고르지 않는다", () => {
    const out = resolveOutputPath({
      inputPath: "/v/IMG_1.MOV",
      postfix: "",
      exists: (p) => p === "/v/IMG_1.MOV",
      platform: "linux"
    });
    expect(out).toBe("/v/IMG_1 (1).MOV");
  });

  it("macOS에서 대소문자만 다른 원본 경로도 피한다", () => {
    const out = resolveOutputPath({
      inputPath: "/v/IMG_1.MOV",
      postfix: "",
      exists: none,
      platform: "darwin"
    });
    expect(out).toBe("/v/IMG_1 (1).MOV");
  });

  it("이미 있는 파일은 덮어쓰지 않고 번호를 붙인다", () => {
    const existing = new Set(["/v/IMG_1_ffp.MOV", "/v/IMG_1_ffp (1).MOV"]);
    const out = resolveOutputPath({
      inputPath: "/v/IMG_1.MOV",
      postfix: "_ffp",
      exists: (p) => existing.has(p),
      platform: "linux"
    });
    expect(out).toBe("/v/IMG_1_ffp (2).MOV");
  });

  it("다른 작업이 예약한 경로를 피한다", () => {
    const out = resolveOutputPath({
      inputPath: "/v/IMG_1.MOV",
      postfix: "_ffp",
      exists: none,
      reserved: ["/v/IMG_1_ffp.MOV"],
      platform: "linux"
    });
    expect(out).toBe("/v/IMG_1_ffp (1).MOV");
  });

  it("남아 있는 임시 파일과 겹치는 이름을 피한다", () => {
    const out = resolveOutputPath({
      inputPath: "/v/IMG_1.MOV",
      postfix: "_ffp",
      exists: (p) => p === "/v/IMG_1_ffp.encoding.MOV",
      platform: "linux"
    });
    expect(out).toBe("/v/IMG_1_ffp (1).MOV");
  });

  it("postfix로 다른 폴더를 가리킬 수 없다", () => {
    const out = resolveOutputPath({
      inputPath: "/v/IMG_1.MOV",
      postfix: "/../../etc/x",
      exists: none,
      platform: "linux"
    });
    expect(out).toBe("/v/IMG_1....etcx.MOV");
  });

  it("상대 경로 입력은 거부한다", () => {
    expect(() =>
      resolveOutputPath({ inputPath: "IMG_1.MOV", postfix: "_ffp", exists: none })
    ).toThrow();
  });
});

describe("tempPathFor", () => {
  it("확장자 앞에 .encoding을 넣는다", () => {
    expect(tempPathFor("/v/IMG_1_ffp.MOV")).toBe("/v/IMG_1_ffp.encoding.MOV");
  });
});

describe("sanitizePostfix", () => {
  it("구분자와 제어 문자를 지운다", () => {
    expect(sanitizePostfix("_a/b\\c\n")).toBe("_abc");
  });
});

describe("isSamePath", () => {
  it("리눅스에서는 대소문자를 구분한다", () => {
    expect(isSamePath("/a/B", "/a/b", "linux")).toBe(false);
    expect(isSamePath("/a/B", "/a/b", "darwin")).toBe(true);
  });
});
