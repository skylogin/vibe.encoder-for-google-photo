import { describe, expect, it } from "vitest";
import {
  canDropDolbyVision,
  cannotKeepHdrMessage,
  describeHdr,
  dolbyVisionDroppedMessage,
  lostHdrTags,
  mergeHdrInfo
} from "./hdrMetadata.js";

describe("mergeHdrInfo", () => {
  it("파일 상자와 첫 프레임의 정보를 합친다", () => {
    const info = mergeHdrInfo({ boxes: new Set(["hvcC", "amve"]) }, [
      "Mastering display metadata",
      "H.26[45] User Data Unregistered SEI message"
    ]);
    expect([...info.tags]).toEqual(["mastering", "ambient"]);
    expect(mergeHdrInfo(null, []).tags.size).toBe(0);
  });
});

describe("lostHdrTags", () => {
  it("원본에만 있는 정보를 돌려준다", () => {
    const source = mergeHdrInfo({ boxes: new Set(["mdcv", "clli"]) }, []);
    const output = mergeHdrInfo(null, ["Content light level metadata"]);
    expect(lostHdrTags(source, output)).toEqual(["mastering"]);
    // 위치가 달라도 정보가 있으면 된다.
    expect(lostHdrTags(source, mergeHdrInfo({ boxes: new Set(["mdcv"]) }, ["Content light level metadata"]))).toEqual([]);
    expect(lostHdrTags(output, source)).toEqual([]);
  });
});

describe("Dolby Vision", () => {
  it("기본 화면이 없는 프로필 5는 다시 인코딩하지 않는다", () => {
    expect(canDropDolbyVision({ profile: 5, compatibility: 0 })).toBe(false);
    expect(canDropDolbyVision({ profile: 8, compatibility: 4 })).toBe(true);
  });

  it("무엇으로 저장했는지 알린다", () => {
    expect(dolbyVisionDroppedMessage({ profile: 8, compatibility: 4 })).toContain("HLG로 저장");
    expect(dolbyVisionDroppedMessage({ profile: 8, compatibility: 1 })).toContain("HDR10으로 저장");
    expect(dolbyVisionDroppedMessage({ profile: 8, compatibility: 9 })).toContain("기본 화면으로 저장");
  });
});

describe("안내 문장", () => {
  it("인코더에 따라 바꿀 것을 알린다", () => {
    expect(cannotKeepHdrMessage(["ambient"], "libx265")).toContain("ffmpeg를 최신 버전으로");
    expect(cannotKeepHdrMessage(["ambient"], "hevc_videotoolbox")).toContain("libx265로 바꾼");
  });

  it("로그에 있는 정보를 적는다", () => {
    expect(
      describeHdr({ tags: new Set(["ambient"]), dolbyVision: { profile: 8, compatibility: 4 } })
    ).toBe("주변 밝기 정보, Dolby Vision 8.4");
    expect(describeHdr({ tags: new Set() })).toBe("추가 정보 없음");
  });
});
