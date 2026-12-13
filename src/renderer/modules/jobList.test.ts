import { describe, expect, it } from "vitest";
import type { JobStatusEvent } from "../../common/ipc.js";
import type { UiJob } from "./types.js";
import { fileNameOf, mergeWithMainJobs } from "./jobList.js";

const mainJob = (id: string, inputPath: string, state: JobStatusEvent["state"]): JobStatusEvent => ({
  id,
  inputPath,
  outputPath: "",
  createdAt: 1,
  updatedAt: 1,
  state
});

describe("fileNameOf", () => {
  it("macOS와 Windows 경로에서 파일 이름을 꺼낸다", () => {
    expect(fileNameOf("/Users/a/IMG_1.MOV")).toBe("IMG_1.MOV");
    expect(fileNameOf("C:\\videos\\IMG_2.MOV")).toBe("IMG_2.MOV");
  });
});

describe("mergeWithMainJobs", () => {
  it("화면이 비어 있으면 main 목록으로 되살린다", () => {
    const merged = mergeWithMainJobs([], [mainJob("a", "/v/A.MOV", "running"), mainJob("b", "/v/B.MOV", "queued")]);
    expect(merged.map((j) => [j.id, j.displayName, j.state])).toEqual([
      ["a", "A.MOV", "running"],
      ["b", "B.MOV", "queued"]
    ]);
  });

  it("main 값으로 갱신하고, main에 없는 화면 작업은 뒤에 남긴다", () => {
    const local: UiJob[] = [
      { ...mainJob("x", "/v/X.MOV", "failed"), displayName: "X.MOV", error: "거부됨" },
      { ...mainJob("a", "/v/A.MOV", "queued"), displayName: "A.MOV" }
    ];
    const merged = mergeWithMainJobs(local, [mainJob("a", "/v/A.MOV", "done")]);
    expect(merged.map((j) => [j.id, j.state])).toEqual([
      ["a", "done"],
      ["x", "failed"]
    ]);
  });
});
