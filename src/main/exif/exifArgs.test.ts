import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildExifCopyArgs } from "./exifArgs.js";
import { ExifService } from "./exifService.js";

describe("buildExifCopyArgs", () => {
  it("메타와 시각 복사를 한 번의 실행으로 합친다", () => {
    expect(buildExifCopyArgs("/in.MOV", "/out.MOV", { copyMetadata: true, copyTimestamps: true })).toEqual([
      "-api",
      "QuickTimeUTC",
      "-api",
      "LargeFileSupport=1",
      "-overwrite_original",
      "-TagsFromFile",
      "/in.MOV",
      "-All:All",
      "-FileModifyDate<CreateDate",
      "-FileModifyDate<CreationDate",
      "-FileCreateDate<CreateDate",
      "-FileCreateDate<CreationDate",
      "/out.MOV"
    ]);
  });

  it("메타만 복사할 수 있다", () => {
    expect(buildExifCopyArgs("/in", "/out", { copyMetadata: true, copyTimestamps: false })).toEqual([
      "-api",
      "QuickTimeUTC",
      "-api",
      "LargeFileSupport=1",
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

const hasTool = (cmd: string) => {
  try {
    execFileSync(cmd, ["-ver"], { stdio: "ignore" });
    return true;
  } catch {
    try {
      execFileSync(cmd, ["-version"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  }
};
const canRunReal = hasTool("exiftool") && hasTool("ffmpeg") && process.platform !== "win32";

/**
 * 실제 exiftool로 파일 시각을 확인한다. exiftool과 ffmpeg가 없으면 건너뛴다.
 * 촬영: 2026-07-01 12:00 KST = 03:00 UTC.
 */
describe.skipIf(!canRunReal)("파일 시각(실제 exiftool, Asia/Seoul)", () => {
  const env = { ...process.env, TZ: "Asia/Seoul" };
  const kst = (file: string) =>
    new Date(fs.statSync(file).mtimeMs).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" });

  const makeMov = (dir: string, name: string) => {
    const file = path.join(dir, name);
    execFileSync("ffmpeg", [
      "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=0.2",
      "-c:v", "mpeg4", "-metadata", "creation_time=2026-07-01T03:00:00Z", file
    ]);
    return file;
  };

  const copy = (src: string, dst: string) => {
    const args = buildExifCopyArgs(src, dst, { copyMetadata: true, copyTimestamps: true });
    execFileSync("exiftool", ["-q", ...(args ?? [])], { env });
  };

  it("CreateDate(UTC)만 있으면 한국 시각 12:00으로 맞춘다", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exif-tz-"));
    try {
      const src = makeMov(dir, "src.mov");
      const dst = makeMov(dir, "dst.mov");
      copy(src, dst);
      expect(kst(dst)).toBe("2026-07-01 12:00:00");
      // 메타 값(UTC 저장)은 그대로다.
      const createDate = execFileSync("exiftool", ["-s3", "-CreateDate", dst], { env }).toString().trim();
      expect(createDate).toBe("2026:07:01 03:00:00");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("시간대가 붙은 CreationDate가 있으면 그 값을 쓴다", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exif-tz-"));
    try {
      const src = makeMov(dir, "src.mov");
      // 해외에서 찍은 영상처럼 다른 시간대 값을 넣는다. 2026-07-01 13:30 KST와 같은 시각.
      execFileSync("exiftool", ["-q", "-overwrite_original", "-Keys:CreationDate=2026:07:01 06:30:00+02:00", src], { env });
      const dst = makeMov(dir, "dst.mov");
      copy(src, dst);
      expect(kst(dst)).toBe("2026-07-01 13:30:00");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(["100%done.mov", "50%20done.mov", "a%f.mov"])(
    "이름에 %%가 있어도 원본에서 복사한다: %s",
    async (name) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exif-pct-"));
      try {
        const src = makeMov(dir, name);
        const dst = makeMov(dir, "dst.mov");
        await new ExifService().copyMetadata(src, dst);
        // 2026-07-01T03:00:00Z. 시각이 맞으면 원본을 제대로 읽은 것이다.
        expect(new Date(fs.statSync(dst).mtimeMs).toISOString()).toBe("2026-07-01T03:00:00.000Z");
        expect(fs.readdirSync(dir).sort()).toEqual([name, "dst.mov"].sort());
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  );
});
