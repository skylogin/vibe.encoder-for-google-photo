import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { ConfigManager } from "./configManager.js";

const dirs: string[] = [];
const tmpDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "encoder-config-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
});

describe("ConfigManager", () => {
  it("파일이 없으면 기본값으로 만든다", () => {
    const dir = tmpDir();
    const config = new ConfigManager(dir);
    expect(config.getEncodeOptions()).toEqual(DEFAULT_ENCODE_OPTIONS);
    expect(fs.existsSync(path.join(dir, "config.json"))).toBe(true);
  });

  it("저장한 옵션을 다음 실행에서 읽는다", () => {
    const dir = tmpDir();
    new ConfigManager(dir).setEncodeOptions({ ...DEFAULT_ENCODE_OPTIONS, crf: 20 });
    expect(new ConfigManager(dir).getEncodeOptions().crf).toBe(20);
  });

  it("예전 설정 파일의 값은 그대로 두고 새 옵션만 기본값으로 채운다", () => {
    const dir = tmpDir();
    const { mode: _mode, minSavingPercent: _min, ...old } = DEFAULT_ENCODE_OPTIONS;
    fs.writeFileSync(
      path.join(dir, "config.json"),
      JSON.stringify({ encodeOptions: { ...old, crf: 21, preset: "slow" } })
    );
    expect(new ConfigManager(dir).getEncodeOptions()).toEqual({
      ...DEFAULT_ENCODE_OPTIONS,
      crf: 21,
      preset: "slow"
    });
  });

  it("도구 경로를 읽고, 모르는 키는 지우지 않는다", () => {
    const dir = tmpDir();
    const file = path.join(dir, "config.json");
    fs.writeFileSync(
      file,
      JSON.stringify({ ffmpeg: { ffmpeg: "/opt/homebrew/bin/ffmpeg" }, presets: [1] })
    );
    const config = new ConfigManager(dir);
    expect(config.getConfig().ffmpeg).toEqual({
      ffmpeg: "/opt/homebrew/bin/ffmpeg",
      ffprobe: "ffprobe",
      exiftool: "exiftool"
    });
    config.setEncodeOptions(DEFAULT_ENCODE_OPTIONS);
    expect(JSON.parse(fs.readFileSync(file, "utf8")).presets).toEqual([1]);
  });

  it("결과물을 만든 postfix를 기억하고, 옵션만 바꾼 값은 기억하지 않는다", () => {
    const dir = tmpDir();
    const config = new ConfigManager(dir);
    expect(config.getUsedPostfixes()).toEqual(["_ffp"]);
    config.setEncodeOptions({ ...DEFAULT_ENCODE_OPTIONS, outputPostfix: "_new" });
    expect(config.getUsedPostfixes()).toEqual(["_ffp"]);
    config.rememberPostfix("_new");
    config.rememberPostfix("");
    config.rememberPostfix(undefined);
    expect(new ConfigManager(dir).getUsedPostfixes()).toEqual(["_new", "_ffp"]);
    config.rememberPostfix("_ffp");
    expect(new ConfigManager(dir).getUsedPostfixes()).toEqual(["_ffp", "_new"]);
  });

  it("기억한 postfix가 없는 설정 파일이면 그때 쓰던 postfix와 기본값을 쓴다", () => {
    const dir = tmpDir();
    const file = path.join(dir, "config.json");
    const encodeOptions = { ...DEFAULT_ENCODE_OPTIONS, outputPostfix: "_new_fp" };
    fs.writeFileSync(file, JSON.stringify({ encodeOptions }));
    expect(new ConfigManager(dir).getUsedPostfixes()).toEqual(["_new_fp", "_ffp"]);
    fs.writeFileSync(file, JSON.stringify({ encodeOptions, usedPostfixes: ["_a/", 3, "", "_a"] }));
    expect(new ConfigManager(dir).getUsedPostfixes()).toEqual(["_a"]);
  });

  it("깨진 파일은 덮어쓰지 않고 기본값을 쓴다", () => {
    const dir = tmpDir();
    const file = path.join(dir, "config.json");
    fs.writeFileSync(file, "{not json");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(new ConfigManager(dir).getEncodeOptions()).toEqual(DEFAULT_ENCODE_OPTIONS);
    expect(fs.readFileSync(file, "utf8")).toBe("{not json");
  });
});
