import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readVideoSampleEntry } from "./mp4Boxes.js";
import { dolbyConfig, makeMov } from "../../testing/makeMov.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "enc-boxes-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const read = (content: Buffer | string) => {
  const file = path.join(dir, "a.mov");
  fs.writeFileSync(file, content);
  return readVideoSampleEntry(file);
};

describe("readVideoSampleEntry", () => {
  it("영상 트랙의 상자만 읽는다", async () => {
    const entry = await read(makeMov({ amve: Buffer.alloc(8) }, { mediaBytes: 500 }));
    // 오디오 트랙에 넣어 둔 clli는 나오지 않는다.
    expect([...(entry?.boxes ?? [])]).toEqual(["hvcC", "amve"]);
    expect(entry?.dolbyVision).toBeUndefined();
  });

  it("Dolby Vision 프로필과 기본 화면 형식을 읽는다", async () => {
    const entry = await read(makeMov({ dvvC: dolbyConfig(8, 4) }));
    expect(entry?.dolbyVision).toEqual({ profile: 8, compatibility: 4 });
  });

  it("64비트 크기로 적힌 상자를 건너뛴다", async () => {
    const entry = await read(makeMov({ mdcv: Buffer.alloc(24) }, { mediaBytes: 100, wideMedia: true }));
    expect(entry?.boxes.has("mdcv")).toBe(true);
  });

  it("MOV가 아니거나 잘린 파일은 null이다", async () => {
    expect(await read("not a movie file at all")).toBeNull();
    expect(await read("")).toBeNull();
    const whole = makeMov({ amve: Buffer.alloc(8) });
    expect(await read(whole.subarray(0, whole.length - 40))).toBeNull();
  });
});
