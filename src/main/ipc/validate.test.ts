import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { parseAddJobRequest, sanitizeEncodeOptions } from "./validate.js";

describe("sanitizeEncodeOptions", () => {
  it("빈 값이면 기본값을 돌려준다", () => {
    expect(sanitizeEncodeOptions(undefined)).toEqual(DEFAULT_ENCODE_OPTIONS);
  });

  it("범위를 벗어난 숫자와 모르는 문자열은 기본값으로 바꾼다", () => {
    const o = sanitizeEncodeOptions({
      crf: 99,
      threads: -1,
      nice: 40,
      preset: "-f null",
      encoder: "h264",
      vtQuality: 0,
      x265Params: "crf=1 -y /tmp/x",
      tagHvc1: "yes",
      mode: "fast",
      minSavingPercent: 99
    });
    expect(o.crf).toBe(DEFAULT_ENCODE_OPTIONS.crf);
    expect(o.threads).toBe(DEFAULT_ENCODE_OPTIONS.threads);
    expect(o.nice).toBe(DEFAULT_ENCODE_OPTIONS.nice);
    expect(o.preset).toBe(DEFAULT_ENCODE_OPTIONS.preset);
    expect(o.encoder).toBe("libx265");
    expect(o.vtQuality).toBe(DEFAULT_ENCODE_OPTIONS.vtQuality);
    expect(o.x265Params).toBe(DEFAULT_ENCODE_OPTIONS.x265Params);
    expect(o.tagHvc1).toBe(true);
    expect(o.mode).toBe("auto");
    expect(o.minSavingPercent).toBe(20);
  });

  it("올바른 값은 그대로 둔다", () => {
    const o = sanitizeEncodeOptions({
      ...DEFAULT_ENCODE_OPTIONS,
      crf: 20,
      threads: 0,
      nice: 0,
      preset: "slow",
      encoder: "hevc_videotoolbox",
      vtQuality: 70,
      x265Params: "aq-mode=3",
      outputPostfix: "_hevc"
    });
    expect(o).toMatchObject({
      crf: 20,
      threads: 0,
      nice: 0,
      preset: "slow",
      encoder: "hevc_videotoolbox",
      vtQuality: 70,
      x265Params: "aq-mode=3",
      outputPostfix: "_hevc"
    });
  });

  it("postfix의 경로 구분자를 지운다", () => {
    expect(sanitizeEncodeOptions({ outputPostfix: "/../x" }).outputPostfix).toBe("..x");
  });
});

describe("parseAddJobRequest", () => {
  const abs = path.resolve("/videos/a.mov");

  it("출력 경로 등 다른 필드는 버린다", () => {
    const req = parseAddJobRequest({
      id: "0b6c-11",
      inputPath: abs,
      outputPath: "/etc/passwd",
      encodeOptions: {}
    });
    expect(req).toEqual({ id: "0b6c-11", inputPath: abs, encodeOptions: DEFAULT_ENCODE_OPTIONS });
    expect("outputPath" in req).toBe(false);
  });

  it("상대 경로와 - 로 시작하는 경로를 거부한다", () => {
    expect(() => parseAddJobRequest({ id: "a", inputPath: "a.mov" })).toThrow();
    expect(() => parseAddJobRequest({ id: "a", inputPath: "-i" })).toThrow();
  });

  it("id 형식이 틀리면 거부한다", () => {
    expect(() => parseAddJobRequest({ id: "../x", inputPath: abs })).toThrow();
    expect(() => parseAddJobRequest({ id: "", inputPath: abs })).toThrow();
  });
});
