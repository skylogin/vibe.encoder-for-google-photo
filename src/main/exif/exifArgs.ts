/**
 * 4GB가 넘는 영상도 끝까지 읽게 한다.
 * exiftool 12.88부터는 기본값이다. 그 전 버전은 큰 파일의 메타를 읽지 못한다.
 */
export const LARGE_FILE_ARGS = ["-api", "LargeFileSupport=1"] as const;

export interface ExifCopyOptions {
  copyMetadata: boolean;
  copyTimestamps: boolean;
}

/**
 * 메타 복사와 파일 시각 복사를 한 번의 exiftool 실행 인자로 만든다.
 * 할 일이 없으면 null을 돌려준다.
 *
 * 파일 시각:
 * - QuickTime CreateDate는 규격상 UTC다. exiftool은 기본으로 이 값을 현지 시각으로 읽는다.
 *   그래서 한국에서는 파일 시각이 9시간 이르게 찍혔다. `-api QuickTimeUTC`로 UTC로 읽게 한다.
 * - 아이폰은 시간대가 붙은 Keys:CreationDate도 기록한다. 이 값이 있으면 이 값을 쓴다.
 *   exiftool은 같은 태그에 여러 번 지정하면 값이 있는 마지막 지정을 쓴다.
 * - QuickTimeUTC는 메타 복사 값에는 영향이 없다. 읽을 때와 쓸 때 같은 규칙을 써서 저장 값이 그대로다.
 */
export const buildExifCopyArgs = (
  inputPath: string,
  outputPath: string,
  options: ExifCopyOptions
): string[] | null => {
  if (!options.copyMetadata && !options.copyTimestamps) return null;
  const args = [
    "-api",
    "QuickTimeUTC",
    ...LARGE_FILE_ARGS,
    "-overwrite_original",
    "-TagsFromFile",
    inputPath
  ];
  if (options.copyMetadata) args.push("-All:All");
  if (options.copyTimestamps) {
    args.push(
      "-FileModifyDate<CreateDate",
      "-FileModifyDate<CreationDate",
      "-FileCreateDate<CreateDate",
      "-FileCreateDate<CreationDate"
    );
  }
  // 경로는 큐에서 절대 경로로 검증하므로 "-"로 시작하지 않는다.
  args.push(outputPath);
  return args;
};
