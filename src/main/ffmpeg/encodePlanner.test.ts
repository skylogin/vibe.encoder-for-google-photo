import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import type { EncodeOptions } from "../../common/types.js";
import { planEncode, type PlanInput, type Sampler } from "./encodePlanner.js";

/** 시험한 옵션마다 정한 크기를 돌려준다. preset을 fast로 두어 보정값은 1이다. */
const samplerOf = (sizeFor: (options: EncodeOptions) => number) =>
  vi.fn<Sampler>(async (options) => [sizeFor(options)]);

const plan = (overrides: Partial<PlanInput> & Pick<PlanInput, "sample">) => {
  const logs: string[] = [];
  const result = planEncode({
    options: { ...DEFAULT_ENCODE_OPTIONS, preset: "fast" },
    media: {
      durationMs: 10_000,
      color: {},
      audioBytes: 0,
      video: { codec: "h264", width: 1920, height: 1080, fps: 30, bitrate: 1_000_000, dolbyVision: false }
    },
    inputBytes: 1000,
    signal: new AbortController().signal,
    log: (message) => logs.push(message),
    ...overrides
  });
  return { result, logs };
};

const isThird = (o: EncodeOptions) => o.crf === 26;
const isSecond = (o: EncodeOptions) => o.crf === 24 && o.x265Params.includes("aq-mode=2");

describe("planEncode", () => {
  it("첫 후보가 목표에 맞으면 다른 후보는 시험하지 않는다", async () => {
    const sample = samplerOf(() => 800);
    const { result, logs } = plan({ sample });
    expect(await result).toMatchObject({
      action: "encode",
      predictedBytes: 800,
      candidate: { order: 1 },
      reason: "원본의 80%로 예상"
    });
    expect(sample).toHaveBeenCalledTimes(1);
    expect(logs).toContain("[predict] 후보 1 지금 설정(CRF 24): 예상 80% -> 선택");
  });

  it("맞지 않으면 2번, 3번 후보로 넘어간다", async () => {
    const second = plan({ sample: samplerOf((o) => (isSecond(o) ? 700 : 1300)) });
    expect((await second.result).candidate?.order).toBe(2);
    const third = plan({ sample: samplerOf((o) => (isThird(o) ? 710 : 950)) });
    expect((await third.result).candidate).toMatchObject({ order: 3, overrides: { crf: 26 } });
  });

  it("맞는 후보가 없으면 원본을 유지하고 가장 작은 예상을 알린다", async () => {
    const { result } = plan({ sample: samplerOf((o) => (isThird(o) ? 830 : 1200)) });
    const decided = await result;
    expect(decided).toMatchObject({ action: "keep", predictedBytes: 830 });
    expect(decided.candidate).toBeUndefined();
    expect(decided.reason).toContain("83%");
  });

  it("오디오 크기를 더해서 비교한다", async () => {
    const media = {
      durationMs: 10_000,
      color: {},
      audioBytes: 100,
      video: { codec: "h264", bitrate: 100, dolbyVision: false }
    };
    expect((await plan({ media, sample: samplerOf(() => 750) }).result).action).toBe("keep");
    // 오디오를 모르면 원본에서 영상을 뺀 나머지로 본다. 100bit/s로 10초면 영상은 125바이트다.
    const unknown = { ...media, audioBytes: undefined };
    expect((await plan({ media: unknown, sample: samplerOf(() => 10) }).result).action).toBe("keep");
  });

  it("최소 절약 비율을 바꾸면 기준이 바뀐다", async () => {
    const options = { ...DEFAULT_ENCODE_OPTIONS, preset: "fast", minSavingPercent: 10 };
    expect((await plan({ options, sample: samplerOf(() => 900) }).result).action).toBe("encode");
  });

  it("HDR은 첫 후보만 시험한다", async () => {
    const sample = samplerOf((o) => (isThird(o) ? 100 : 900));
    const media = { durationMs: 10_000, color: { transfer: "arib-std-b67" }, audioBytes: 0 };
    expect((await plan({ media, sample }).result).action).toBe("keep");
    expect(sample).toHaveBeenCalledTimes(1);
  });

  it("수동이거나 길이를 모르는 영상은 시험하지 않는다", async () => {
    const sample = samplerOf(() => 100);
    const manual = plan({ sample, options: { ...DEFAULT_ENCODE_OPTIONS, mode: "manual" } });
    expect((await manual.result).candidate?.order).toBe(1);
    const unknown = plan({ sample, media: { color: {} } });
    expect((await unknown.result).action).toBe("encode");
    expect(sample).not.toHaveBeenCalled();
  });

  it("비트레이트가 높아도 시험하고, 줄지 않으면 원본을 유지한다", async () => {
    // 1시간 43분 인코딩한 뒤 결과가 원본의 95%를 넘어 버린 실제 영상의 값이다.
    const video = { codec: "hevc", width: 1080, height: 1920, fps: 59.98, bitrate: 31_100_000, dolbyVision: false };
    const media = { durationMs: 10_000, color: { transfer: "arib-std-b67" }, audioBytes: 0, video };
    const { result, logs } = plan({ sample: samplerOf(() => 950), media });
    expect((await result).action).toBe("keep");
    expect(logs[0]).toBe("[analyze] hevc 1080x1920 59.98fps 31.1Mbps bpp=0.375 HLG");
  });

  it("긴 영상은 구간 5개를 시험하고, 시험에는 medium preset을 쓴다", async () => {
    const sample = samplerOf(() => 1);
    await plan({ sample, options: DEFAULT_ENCODE_OPTIONS, media: { durationMs: 60_000, color: {} } }).result;
    expect(sample).toHaveBeenCalledTimes(5);
    expect(sample.mock.calls[0]?.[0].preset).toBe("medium");
    expect(sample.mock.calls[4]?.[1]).toEqual({ start: 53, length: 2 });
  });

  it("시험이 실패하면 지금 설정으로 인코딩한다", async () => {
    const { result, logs } = plan({
      sample: async () => {
        throw new Error("broken");
      }
    });
    expect(await result).toMatchObject({ action: "encode", candidate: { order: 1 } });
    expect(logs.some((l) => l.includes("시험 실패: broken"))).toBe(true);
  });

  it("취소하면 남은 시험을 하지 않고 오류를 던진다", async () => {
    const aborter = new AbortController();
    const sample = vi.fn<Sampler>(async () => {
      aborter.abort();
      return [1];
    });
    const media = { durationMs: 60_000, color: {} };
    await expect(plan({ sample, media, signal: aborter.signal }).result).rejects.toThrow();
    expect(sample).toHaveBeenCalledTimes(1);
  });
});
