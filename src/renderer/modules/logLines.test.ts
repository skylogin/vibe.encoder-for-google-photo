import { describe, expect, it } from "vitest";
import { appendCapped, mergeLogLines } from "./logLines.js";

describe("appendCapped", () => {
  it("한도를 넘으면 오래된 줄을 버린다", () => {
    expect(appendCapped(["a", "b", "c"], "d", 3)).toEqual(["b", "c", "d"]);
    expect(appendCapped(["a"], "b", 3)).toEqual(["a", "b"]);
  });

  it("원래 배열을 바꾸지 않는다", () => {
    const lines = ["a"];
    appendCapped(lines, "b", 3);
    expect(lines).toEqual(["a"]);
  });
});

describe("mergeLogLines", () => {
  it("파일 줄 뒤에 새 실시간 줄만 붙인다", () => {
    expect(mergeLogLines(["a", "b"], ["b", "c"], 10)).toEqual(["a", "b", "c"]);
  });

  it("한도만큼 최근 줄을 남긴다", () => {
    expect(mergeLogLines(["a", "b"], ["c"], 2)).toEqual(["b", "c"]);
  });
});
