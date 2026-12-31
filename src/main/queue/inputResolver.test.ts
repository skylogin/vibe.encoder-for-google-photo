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
  it("결과물이 옆에 있는 원본은 빼고, 이름만 비슷하거나 빈 결과물은 무시한다", async () => {
    const done = touch("IMG_1.MOV");
    touch("IMG_1_ffp.MOV");
    const other = touch("IMG_10.MOV");
    const broken = touch("IMG_2.MOV");
    fs.writeFileSync(path.join(dir, "IMG_2_ffp.MOV"), "");

    const result = await resolveInputs([done, other, broken], { postfix: "_ffp" });
    expect(result.files).toEqual([other, broken]);
    expect(result.skipped).toEqual([{ path: done, reason: "converted" }]);
    expect(result.sizes).toEqual({ [done]: 1, [other]: 1, [broken]: 1 });
    // postfix를 바꾸면 다른 결과물을 만드는 것이라 넣는다. 비우면 원본과 이름이 같아 보지 않는다.
    expect((await resolveInputs([done], { postfix: "_new" })).files).toEqual([done]);
    expect((await resolveInputs([done], { postfix: "" })).files).toEqual([done]);
  });

  it("이미 목록에 있는 원본은 뺀다", async () => {
    const a = touch("IMG_1.MOV");
    const b = touch("IMG_2.MOV");
    const result = await resolveInputs([dir], { postfix: "_ffp", isQueued: (p) => p === a });
    expect(result.files).toEqual([b]);
    expect(result.skipped).toEqual([{ path: a, reason: "in-queue" }]);
  });

  it("폴더를 넣으면 안의 영상만 이름 순서로 고르고 나머지는 이유와 함께 뺀다", async () => {
    const b = touch("trip", "IMG_2.MOV");
    const a = touch("trip", "IMG_1.MOV");
    touch("trip", "IMG_0_ffp.MOV");
    touch("trip", "IMG_3.HEIC");
    touch("trip", ".DS_Store");
    const nested = touch("trip", "day2", "IMG_4.mp4");

    const result = await resolveInputs([path.join(dir, "trip")], { postfix: "_ffp" });
    expect(result.files).toEqual([a, b, nested]);
    expect(result.skipped.map((s) => [path.basename(s.path), s.reason])).toEqual([
      ["IMG_0_ffp.MOV", "already-encoded"],
      ["IMG_3.HEIC", "not-video"]
    ]);
  });

  it("같은 파일을 두 번 넣어도 한 번만 고른다", async () => {
    const a = touch("IMG_1.MOV");
    const result = await resolveInputs([a, a, dir], { postfix: "_ffp" });
    expect(result.files).toEqual([a]);
  });

  it("postfix를 바꿔도 예전 결과물은 빼고, 다시 넣을 수 있게 크기를 알려 준다", async () => {
    const original = touch("IMG_1.MOV");
    const old = touch("IMG_2_ffp.MOV");
    const result = await resolveInputs([dir, old], { postfix: "_new_fp", usedPostfixes: ["_ffp"] });
    expect(result.files).toEqual([original]);
    expect(result.skipped).toEqual([{ path: old, reason: "old-output" }]);
    expect(result.sizes).toEqual({ [original]: 1, [old]: 1 });
  });

  it("개수를 넘은 영상은 빼고 알리며, 다시 넣으면 남은 영상을 담는다", async () => {
    const paths = ["1", "2", "3", "4", "5"].map((n) => touch(`IMG_${n}.MOV`));
    touch("IMG_1_ffp.MOV");
    touch("IMG_6.HEIC");
    const options = { postfix: "_ffp", maxFiles: 2 };

    // 이미 변환한 IMG_1은 개수에 들지 않는다.
    const first = await resolveInputs([dir], options);
    expect(first.files).toEqual([paths[1], paths[2]]);
    expect(first.skipped.filter((s) => s.reason === "over-limit").map((s) => s.path)).toEqual([
      paths[3],
      paths[4]
    ]);
    expect(Object.keys(first.sizes)).toEqual([paths[0], paths[1], paths[2]]);

    const second = await resolveInputs([dir], {
      ...options,
      isQueued: (p) => first.files.includes(p)
    });
    expect(second.files).toEqual([paths[3], paths[4]]);
    expect(second.skipped.some((s) => s.reason === "over-limit")).toBe(false);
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
