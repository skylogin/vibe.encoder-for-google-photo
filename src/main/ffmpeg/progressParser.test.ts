import { describe, expect, it } from "vitest";
import { buildSnapshot, LineSplitter, ProgressParser, RingBuffer } from "./progressParser.js";

const block = (outTime: string, extra = "") =>
  `frame=10\nfps=24.5\nbitrate=1500.2kbits/s\ntotal_size=1048576\nout_time_us=${outTime}\nout_time=00:00:00.000000\n${extra}speed=0.5x\nprogress=continue\n`;

describe("LineSplitter", () => {
  it("조각 경계에서 끊긴 줄을 다음 조각과 합친다", () => {
    const s = new LineSplitter();
    expect(s.push("out_time=00:00:0")).toEqual([]);
    expect(s.push("1.000000\nprogress=con")).toEqual(["out_time=00:00:01.000000"]);
    expect(s.push("tinue\n")).toEqual(["progress=continue"]);
    expect(s.flush()).toEqual([]);
  });

  it("끝에 남은 줄을 flush로 돌려준다", () => {
    const s = new LineSplitter();
    s.push("a\nb");
    expect(s.flush()).toEqual(["b"]);
  });
});

describe("ProgressParser", () => {
  it("블록이 끝날 때 한 번만 진행 상태를 만든다", () => {
    const p = new ProgressParser(60_000, () => 0, 0);
    expect(p.push(block("30000000").slice(0, 40))).toEqual([]);
    const snaps = p.push(block("30000000").slice(40));
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({
      percent: 50,
      outTimeMs: 30_000,
      fps: 24.5,
      bitrateKbps: 1500.2,
      sizeBytes: 1_048_576,
      speed: 0.5,
      etaMs: 60_000
    });
  });

  it("조각이 잘려도 진행률이 0%로 튀지 않는다", () => {
    const p = new ProgressParser(60_000, () => 0, 0);
    const text = block("30000000");
    const snaps = text.split("").flatMap((ch) => p.push(ch));
    expect(snaps.map((s) => s.percent)).toEqual([50]);
  });

  it("progress=end면 100%와 ETA 0을 낸다", () => {
    const p = new ProgressParser(60_000, () => 0, 0);
    const [snap] = p.push("out_time_us=59000000\nspeed=1x\nprogress=end\n");
    expect(snap.percent).toBe(100);
    expect(snap.etaMs).toBe(0);
  });

  it("speed가 N/A면 경과 시간으로 ETA를 계산한다", () => {
    let now = 0;
    const p = new ProgressParser(100_000, () => now, 0);
    now = 10_000;
    const [snap] = p.push("out_time_us=20000000\nspeed=N/A\nprogress=continue\n");
    expect(snap.speed).toBeUndefined();
    // 10초에 20초 분량 → 2배속, 남은 80초 → 40초
    expect(snap.etaMs).toBe(40_000);
  });

  it("out_time만 있어도 읽는다", () => {
    const p = new ProgressParser(4_000, () => 0, 0);
    const [snap] = p.push("out_time=00:00:01.000000\nprogress=continue\n");
    expect(snap.outTimeMs).toBe(1_000);
    expect(snap.percent).toBe(25);
  });
});

describe("buildSnapshot", () => {
  it("시간 정보가 없으면 null을 돌려준다", () => {
    expect(buildSnapshot({ fields: { progress: "continue", out_time: "N/A" } })).toBeNull();
  });

  it("길이를 모르면 진행률 0과 ETA 없음으로 둔다", () => {
    const snap = buildSnapshot({ fields: { out_time_us: "1000000", progress: "continue" } });
    expect(snap).toMatchObject({ percent: 0, outTimeMs: 1000, etaMs: undefined });
  });
});

describe("RingBuffer", () => {
  it("용량을 넘으면 오래된 항목을 버린다", () => {
    const r = new RingBuffer<number>(3);
    [1, 2, 3, 4, 5].forEach((n) => r.push(n));
    expect(r.toArray()).toEqual([3, 4, 5]);
  });
});
