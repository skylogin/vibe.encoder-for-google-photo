import { describe, expect, it } from "vitest";
import { buildExifCopyArgs } from "./exifArgs.js";

describe("buildExifCopyArgs", () => {
  it("메타와 시각 복사를 한 번의 실행으로 합친다", () => {
    expect(buildExifCopyArgs("/in.MOV", "/out.MOV", { copyMetadata: true, copyTimestamps: true })).toEqual([
      "-overwrite_original",
      "-TagsFromFile",
      "/in.MOV",
      "-All:All",
      "-FileModifyDate<CreateDate",
      "-FileCreateDate<CreateDate",
      "/out.MOV"
    ]);
  });

  it("메타만 복사할 수 있다", () => {
    expect(buildExifCopyArgs("/in", "/out", { copyMetadata: true, copyTimestamps: false })).toEqual([
      "-overwrite_original",
      "-TagsFromFile",
      "/in",
      "-All:All",
      "/out"
    ]);
  });

  it("둘 다 끄면 실행하지 않는다", () => {
    expect(buildExifCopyArgs("/in", "/out", { copyMetadata: false, copyTimestamps: false })).toBeNull();
  });
});
