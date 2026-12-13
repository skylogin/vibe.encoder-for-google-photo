export interface ExifCopyOptions {
  copyMetadata: boolean;
  copyTimestamps: boolean;
}

/**
 * 메타 복사와 파일 시각 복사를 한 번의 exiftool 실행 인자로 만든다.
 * 할 일이 없으면 null을 돌려준다.
 */
export const buildExifCopyArgs = (
  inputPath: string,
  outputPath: string,
  options: ExifCopyOptions
): string[] | null => {
  if (!options.copyMetadata && !options.copyTimestamps) return null;
  const args = ["-overwrite_original", "-TagsFromFile", inputPath];
  if (options.copyMetadata) args.push("-All:All");
  if (options.copyTimestamps) args.push("-FileModifyDate<CreateDate", "-FileCreateDate<CreateDate");
  // 경로는 큐에서 절대 경로로 검증하므로 "-"로 시작하지 않는다.
  args.push(outputPath);
  return args;
};
