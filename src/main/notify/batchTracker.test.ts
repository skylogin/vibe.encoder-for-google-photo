import { describe, expect, it } from "vitest";
import type { Job, JobState } from "../../common/types.js";
import { BatchTracker } from "./batchTracker.js";

type Tracked = Pick<Job, "id" | "state" | "inputBytes" | "progress" | "result">;
const make = (id: string, state: JobState, extra: Partial<Tracked> = {}): Tracked => ({
  id,
  state,
  inputBytes: 100_000_000,
  ...extra
});
const encoded = { result: { kind: "encoded" as const, inputBytes: 100_000_000, outputBytes: 60_000_000 } };

describe("BatchTracker.onStatus", () => {
  it("마지막 영상이 끝났을 때 한 번만 알린다", () => {
    const tracker = new BatchTracker();
    const a = make("a", "done", encoded);
    expect(tracker.onStatus(a, [a, make("b", "queued")])).toBeNull();
    const b = make("b", "done", encoded);
    expect(tracker.onStatus(b, [a, b])).toEqual({
      title: "인코딩을 모두 마쳤습니다",
      body: "영상 2개에서 총 80.0MB 절약 (40%)"
    });
    // 다음 묶음에는 앞 묶음의 결과를 넣지 않는다.
    const c = make("c", "done", encoded);
    expect(tracker.onStatus(c, [a, b, c])?.body).toContain("영상 1개");
  });

  it("실패가 있으면 개수를 알리고, 다시 시도하면 뺀다", () => {
    const tracker = new BatchTracker();
    const failed = make("a", "failed");
    expect(tracker.onStatus(failed, [failed, make("b", "running")])).toBeNull();
    const b = make("b", "done", encoded);
    expect(tracker.onStatus(b, [failed, b])).toEqual({
      title: "인코딩이 끝났습니다. 실패한 영상이 있습니다",
      body: "영상 1개에서 총 40.0MB 절약 (40%) · 실패 1개는 목록에서 확인하세요"
    });

    tracker.onStatus(failed, [failed, make("b", "running")]);
    tracker.onStatus(make("a", "queued"), [make("a", "queued")]);
    const retried = make("a", "done", encoded);
    expect(tracker.onStatus(retried, [retried])?.title).toBe("인코딩을 모두 마쳤습니다");
  });

  it("모두 취소하면 알리지 않는다", () => {
    const canceled = make("a", "canceled");
    expect(new BatchTracker().onStatus(canceled, [canceled])).toBeNull();
  });
});

describe("BatchTracker.progress", () => {
  it("끝난 영상과 지금 영상을 원본 크기로 더한다", () => {
    const tracker = new BatchTracker();
    const a = make("a", "done", encoded);
    const b = make("b", "running", { progress: { percent: 50, outTimeMs: 0 } });
    const c = make("c", "queued", { inputBytes: 200_000_000 });
    tracker.onStatus(a, [a, b, c]);
    expect(tracker.progress([a, b, c])).toBeCloseTo(150 / 400);
  });

  it("앞 묶음에서 끝난 영상은 세지 않고, 진행 중인 영상이 없으면 null이다", () => {
    const old = make("old", "done", encoded);
    const now = make("b", "running", { progress: { percent: 25, outTimeMs: 0 } });
    expect(new BatchTracker().progress([old, now])).toBeCloseTo(0.25);
    expect(new BatchTracker().progress([old, make("c", "queued")])).toBeNull();
  });
});
