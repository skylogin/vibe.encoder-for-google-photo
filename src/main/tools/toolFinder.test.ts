import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_TOOL_PATHS } from "../../common/defaults.js";
import { findTool, findTools } from "./toolFinder.js";

/** 있는 실행 파일을 정해 두고 찾는다. */
const withFiles = (files: string[], platform: NodeJS.Platform = "darwin", envPath = "/usr/bin") => ({
  envPath,
  platform,
  isExecutable: (file: string) => files.includes(file)
});

describe.skipIf(path.sep === "\\")("findTool", () => {
  it("PATH에 없으면 Homebrew와 MacPorts 위치에서 찾는다", () => {
    expect(findTool("ffmpeg", withFiles(["/opt/homebrew/bin/ffmpeg"]))).toBe("/opt/homebrew/bin/ffmpeg");
    expect(findTool("ffmpeg", withFiles(["/usr/local/bin/ffmpeg"]))).toBe("/usr/local/bin/ffmpeg");
    expect(findTool("ffmpeg", withFiles(["/opt/local/bin/ffmpeg"]))).toBe("/opt/local/bin/ffmpeg");
  });

  it("PATH에 있는 것을 먼저 쓴다", () => {
    const files = ["/custom/ffmpeg", "/opt/homebrew/bin/ffmpeg"];
    expect(findTool("ffmpeg", withFiles(files, "darwin", "/usr/bin:/custom"))).toBe("/custom/ffmpeg");
  });

  it("설정에 경로를 적었으면 다른 곳을 찾지 않는다", () => {
    const options = withFiles(["/opt/homebrew/bin/ffmpeg"]);
    expect(findTool("/my/ffmpeg", options)).toBeNull();
    expect(findTool("/opt/homebrew/bin/ffmpeg", options)).toBe("/opt/homebrew/bin/ffmpeg");
  });

  it("macOS가 아니면 PATH만 본다", () => {
    expect(findTool("ffmpeg", withFiles(["/usr/local/bin/ffmpeg"], "linux"))).toBeNull();
  });

  it("폴더는 실행 파일로 보지 않는다", () => {
    expect(findTool("/usr", { platform: "linux" })).toBeNull();
    expect(findTool("sh", { platform: "linux", envPath: "/bin" })).toBe("/bin/sh");
  });
});

describe.skipIf(path.sep === "\\")("findTools", () => {
  it("찾은 도구는 전체 경로로 바꾸고, 못 찾은 도구를 알린다", () => {
    const files = ["/opt/homebrew/bin/ffmpeg", "/opt/homebrew/bin/ffprobe"];
    expect(findTools(DEFAULT_TOOL_PATHS, withFiles(files))).toEqual({
      paths: {
        ffmpeg: "/opt/homebrew/bin/ffmpeg",
        ffprobe: "/opt/homebrew/bin/ffprobe",
        exiftool: "exiftool"
      },
      missing: ["exiftool"]
    });
  });
});
