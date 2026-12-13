export type DiffStatus = "match" | "diff" | "missing";

export interface MetadataDiffRow {
  key: string;
  source?: unknown;
  encoded?: unknown;
  status: DiffStatus;
}

/** 메타 팝업과 비교 팝업이 "주요 정보"로 묶는 키. */
export const IMPORTANT_METADATA_KEYS: ReadonlySet<string> = new Set([
  "SourceFile",
  "FileName",
  "FileSize",
  "CreateDate",
  "FileCreateDate",
  "ModifyDate",
  "FileModifyDate",
  "FileType",
  "MIMEType",
  "FileTypeExtension",
  "FileExtension",
  "Duration",
  "MediaDuration",
  "ImageWidth",
  "ImageHeight",
  "SourceImageWidth",
  "SourceImageHeight",
  "VideoCodec",
  "CompressorName",
  "Compression",
  "CodecID",
  "Make",
  "Model",
  "GPSLatitude",
  "GPSLongitude"
]);

/**
 * 인코딩 뒤에도 같아야 하는 키. verify 단계에서 비교한다.
 * 파일 이름·크기·코덱처럼 인코딩으로 당연히 바뀌는 값은 넣지 않는다.
 */
export const PRESERVED_METADATA_KEYS = [
  "CreateDate",
  "CreationDate",
  "Make",
  "Model",
  "GPSLatitude",
  "GPSLongitude",
  "GPSCoordinates"
] as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const buildDiff = (
  source: Record<string, unknown>,
  encoded: Record<string, unknown>
): MetadataDiffRow[] => {
  const keys = new Set([...Object.keys(source ?? {}), ...Object.keys(encoded ?? {})]);
  const rows: MetadataDiffRow[] = [];
  keys.forEach((key) => {
    const s = source?.[key];
    const e = encoded?.[key];
    let status: DiffStatus = "match";
    if (s === undefined || e === undefined) status = "missing";
    else if (!same(s, e)) status = "diff";
    rows.push({ key, source: s, encoded: e, status });
  });
  return rows.sort((a, b) => a.key.localeCompare(b.key));
};

/** 원본에 있던 보존 대상 키 중 결과물에서 없거나 달라진 키를 돌려준다. */
export const findLostMetadata = (
  source: Record<string, unknown>,
  encoded: Record<string, unknown>
): string[] =>
  PRESERVED_METADATA_KEYS.filter(
    (key) => source[key] !== undefined && !same(source[key], encoded[key])
  );
