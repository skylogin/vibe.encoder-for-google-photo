import { describe, expect, it } from "vitest";
import { classifyInput, describeSkipped, summarizeSkipped } from "./inputFilter.js";

describe("classifyInput", () => {
  it("아이폰·안드로이드 영상은 넣는다(대소문자 무시)", () => {
    expect(classifyInput("/v/IMG_0001.MOV", "_ffp")).toBeNull();
    expect(classifyInput("/v/PXL_1.mp4", "_ffp")).toBeNull();
    expect(classifyInput("C:\\v\\clip.M4V", "_ffp")).toBeNull();
  });

  it("사진·문서·확장자 없는 파일은 뺀다", () => {
    expect(classifyInput("/v/IMG_0001.HEIC", "_ffp")).toBe("not-video");
    expect(classifyInput("/v/notes.txt", "_ffp")).toBe("not-video");
    expect(classifyInput("/v/README", "_ffp")).toBe("not-video");
  });

  it("이 앱이 만든 결과물과 임시 파일은 뺀다", () => {
    expect(classifyInput("/v/IMG_1_ffp.MOV", "_ffp")).toBe("already-encoded");
    expect(classifyInput("/v/IMG_1_ffp (2).MOV", "_ffp")).toBe("already-encoded");
    expect(classifyInput("/v/IMG_1_ffp.encoding.MOV", "_ffp")).toBe("temp-file");
    expect(classifyInput("/v/._IMG_1.MOV", "_ffp")).toBe("hidden");
  });

  it("postfix가 이름 중간에 있으면 결과물로 보지 않는다", () => {
    expect(classifyInput("/v/IMG_ffp_trip.MOV", "_ffp")).toBeNull();
  });

  it("postfix가 비어 있으면 결과물 검사를 하지 않는다", () => {
    expect(classifyInput("/v/IMG_1 (1).MOV", "")).toBeNull();
  });

  it("postfix의 정규식 글자를 그대로 비교한다", () => {
    expect(classifyInput("/v/IMG_1.x.MOV", ".x")).toBe("already-encoded");
    expect(classifyInput("/v/IMG_1ax.MOV", ".x")).toBeNull();
  });
});

describe("classifyInput 예전 postfix", () => {
  it("예전 postfix로 만든 결과물은 이유를 따로 알린다", () => {
    const used = ["_new_fp", "_ffp"];
    expect(classifyInput("/v/IMG_1_ffp.MOV", "_new_fp", used)).toBe("old-output");
    expect(classifyInput("/v/IMG_1_ffp (1).MOV", "_new_fp", used)).toBe("old-output");
    expect(classifyInput("/v/IMG_1_ffp_new_fp.MOV", "_new_fp", used)).toBe("already-encoded");
    expect(classifyInput("/v/IMG_1.MOV", "_new_fp", used)).toBeNull();
    // 지금 postfix를 비워도 예전 결과물은 알아본다. 기억한 값이 비어 있으면 무시한다.
    expect(classifyInput("/v/IMG_1_ffp.MOV", "", used)).toBe("old-output");
    expect(classifyInput("/v/IMG_1.MOV", "", [""])).toBeNull();
  });
});

describe("describeSkipped", () => {
  it("개수를 넘은 영상이 있을 때만 이어서 넣는 방법을 알린다", () => {
    expect(describeSkipped([{ path: "/a", reason: "not-video" }])).toBe(
      "1개는 넣지 않았습니다: 영상 파일이 아님 1개"
    );
    expect(describeSkipped([{ path: "/a", reason: "over-limit" }])).toBe(
      "1개는 넣지 않았습니다: 한 번에 넣는 2,000개를 넘은 영상 1개. 같은 폴더나 파일을 다시 넣으면 남은 영상을 이어서 담습니다."
    );
  });
});

describe("summarizeSkipped", () => {
  it("이유별 개수로 요약한다", () => {
    expect(
      summarizeSkipped([
        { path: "/a", reason: "already-encoded" },
        { path: "/b", reason: "not-video" },
        { path: "/c", reason: "already-encoded" }
      ])
    ).toBe("이미 만든 결과물 2개, 영상 파일이 아님 1개");
  });
});
