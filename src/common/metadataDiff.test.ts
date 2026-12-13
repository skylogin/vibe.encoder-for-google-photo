import { describe, expect, it } from "vitest";
import { buildDiff, findLostMetadata } from "./metadataDiff.js";

describe("buildDiff", () => {
  it("같음·다름·없음을 구분하고 키 순으로 정렬한다", () => {
    expect(buildDiff({ B: 1, A: "x", C: 3 }, { A: "x", B: 2, D: 4 })).toEqual([
      { key: "A", source: "x", encoded: "x", status: "match" },
      { key: "B", source: 1, encoded: 2, status: "diff" },
      { key: "C", source: 3, encoded: undefined, status: "missing" },
      { key: "D", source: undefined, encoded: 4, status: "missing" }
    ]);
  });
});

describe("findLostMetadata", () => {
  it("원본에 있던 촬영일·GPS가 빠지면 알려 준다", () => {
    expect(
      findLostMetadata(
        { CreateDate: "2026:01:01 10:00:00", GPSLatitude: "37 deg", Make: "Apple" },
        { CreateDate: "2026:01:01 10:00:00", Make: "Apple" }
      )
    ).toEqual(["GPSLatitude"]);
  });

  it("원본에 없던 키는 따지지 않는다", () => {
    expect(findLostMetadata({}, { Make: "Apple" })).toEqual([]);
  });
});
