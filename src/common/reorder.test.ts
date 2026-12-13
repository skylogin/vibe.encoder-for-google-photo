import { describe, expect, it } from "vitest";
import { reorderQueued } from "./reorder.js";

const job = (id: string, state = "queued") => ({ id, state });

describe("reorderQueued", () => {
  it("대기 작업만 주어진 순서로 바꾸고 나머지는 앞에 둔다", () => {
    const jobs = [job("a"), job("r", "running"), job("b"), job("c")];
    expect(reorderQueued(jobs, ["c", "a", "b"]).map((j) => j.id)).toEqual(["r", "c", "a", "b"]);
  });

  it("순서에 없는 대기 작업은 맨 뒤에 남고, 모르는 id와 실행 중 작업 id는 무시한다", () => {
    const jobs = [job("a"), job("b"), job("r", "running")];
    expect(reorderQueued(jobs, ["x", "r", "b"]).map((j) => j.id)).toEqual(["r", "b", "a"]);
  });
});
