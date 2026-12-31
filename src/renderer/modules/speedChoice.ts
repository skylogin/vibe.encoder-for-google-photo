/** 옵션 화면의 속도 선택. 따로 저장하지 않고 preset에서 구한다. */
export type SpeedChoice = "small" | "fast" | "custom";

/**
 * 같은 CRF에서 slow는 veryslow보다 2.2~4.6배 빨랐다.
 * 결과물은 1~9% 컸고 VMAF 차이는 0.2 안이었다(공개 영상 4개, x265, 4코어).
 */
export const SPEED_PRESETS: Readonly<Partial<Record<SpeedChoice, string>>> = {
  small: "veryslow",
  fast: "slow"
};

/** preset에 맞는 속도 선택을 찾는다. 두 값이 아니면 사용자가 직접 고른 것이다. */
export const speedChoiceOf = (preset: string): SpeedChoice => {
  if (preset === SPEED_PRESETS.small) return "small";
  return preset === SPEED_PRESETS.fast ? "fast" : "custom";
};
