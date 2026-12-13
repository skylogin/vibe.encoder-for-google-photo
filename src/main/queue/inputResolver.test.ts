import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveInputs } from "./inputResolver.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "enc-input-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const touch = (...parts: string[]) => {
  const p = path.join(dir, ...parts);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, "x");
  return p;
};

describe("resolveInputs", () => {
  it("폴더를 넣으면 안의 영상만 이름 순서로 고르고 나머지는 이유와 함께 뺀다", async () => {
    const b = touch("trip", "IMG_2.MOV");
    const a = touch("trip", "IMG_1.MOV");
    touch("trip", "IMG_1_ffp.MOV");
    touch("trip", "IMG_3.HEIC");
    touch("trip", ".DS_Store");
    const nested = touch("trip", "day2", "IMG_4.mp4");

    const result = await resolveInputs([path.join(dir, "trip")], { postfix: "_ffp" });
    expect(result.files).toEqual([a, b, nested]);
    expect(result.skipped.map((s) => [path.basename(s.path), s.reason])).toEqual([
      ["IMG_1_ffp.MOV", "already-encoded"],
      ["IMG_3.HEIC", "not-video"]
    ]);
  });

  it("같은 파일을 두 번 넣어도 한 번만 고른다", async () => {
    const a = touch("IMG_1.MOV");
    const result = await resolveInputs([a, a, dir], { postfix: "_ffp" });
    expect(result.files).toEqual([a]);
  });

  it("없는 경로는 찾을 수 없음으로 뺀다", async () => {
    const result = await resolveInputs([path.join(dir, "missing.MOV")], { postfix: "_ffp" });
    expect(result.skipped).toEqual([{ path: path.join(dir, "missing.MOV"), reason: "not-found" }]);
  });

  it("정해진 깊이보다 깊은 폴더는 들어가지 않는다", async () => {
    touch("a", "b", "c", "IMG_deep.MOV");
    const result = await resolveInputs([dir], { postfix: "_ffp", maxDepth: 2 });
    expect(result.files).toEqual([]);
  });
});
