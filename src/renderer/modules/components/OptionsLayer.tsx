import { useEffect } from "react";
import type { UiOptions } from "../types.js";
import { SPEED_PRESETS, speedChoiceOf, type SpeedChoice } from "../speedChoice.js";
import {
  DEFAULT_MIN_SAVING_PERCENT,
  DEFAULT_VT_QUALITY,
  MIN_SAVING_RANGE,
  X265_PRESETS
} from "../../../common/defaults.js";

interface OptionsLayerProps {
  options: UiOptions;
  onClose: () => void;
  onChange: (next: UiOptions) => void;
  onReset: () => void;
}

export const OptionsLayer = ({ options, onClose, onChange, onReset }: OptionsLayerProps) => {
  const encoder = options.encoder ?? "libx265";
  const isVt = encoder === "hevc_videotoolbox";
  const speed = speedChoiceOf(options.preset);
  const isAuto = (options.mode ?? "auto") === "auto";
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-slate-900 border border-slate-700 rounded-xl p-6 w-[520px] max-h-[94vh] overflow-y-auto shadow-xl relative">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-semibold text-slate-100">옵션</h2>
          <div className="flex items-center gap-3">
            <button
              className="text-xs px-3 py-1 rounded-lg border border-slate-700 text-slate-300 hover:border-slate-500"
              onClick={onReset}
            >
              기본값으로 되돌리기
            </button>
            <button className="text-slate-400 hover:text-slate-200" onClick={onClose}>
              닫기
            </button>
          </div>
        </div>

        <div className="space-y-4 text-sm">
          <div>
            <label className="flex justify-between mb-1 text-slate-300">
              <span>명령 선택</span>
            </label>
            <select
              value={isAuto ? "auto" : "manual"}
              onChange={(e) => onChange({ ...options, mode: e.target.value as UiOptions["mode"] })}
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-2 text-slate-100"
            >
              <option value="auto">자동 (영상마다 짧게 시험해서 고름, 기본)</option>
              <option value="manual">수동 (모든 영상에 아래 값을 그대로 씀)</option>
            </select>
            <div className="text-[11px] text-slate-400 mt-1">
              {isAuto
                ? "아래 값을 먼저 시험합니다. 충분히 줄지 않으면 SDR 영상만 화질을 조금 낮춰 보고, 그래도 안 되면 원본을 유지합니다."
                : "결과물이 원본의 95%보다 크면 수동에서도 원본을 유지합니다."}
            </div>
          </div>

          {isAuto && (
            <LabeledRange
              label="최소 절약 비율 (이만큼 줄지 않으면 원본 유지)"
              value={options.minSavingPercent ?? DEFAULT_MIN_SAVING_PERCENT}
              min={MIN_SAVING_RANGE.min}
              max={MIN_SAVING_RANGE.max}
              step={5}
              unit="%"
              onChange={(v) => onChange({ ...options, minSavingPercent: v })}
            />
          )}

          <div>
            <label className="flex justify-between mb-1 text-slate-300">
              <span>인코더</span>
            </label>
            <select
              value={encoder}
              onChange={(e) =>
                onChange({ ...options, encoder: e.target.value as UiOptions["encoder"] })
              }
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-2 text-slate-100"
            >
              <option value="libx265">libx265 (소프트웨어, 고화질·느림, 기본)</option>
              <option value="hevc_videotoolbox">VideoToolbox (macOS 하드웨어, 빠름)</option>
            </select>
            {isVt && (
              <div className="text-[11px] text-amber-300/80 mt-1">
                하드웨어 인코딩은 훨씬 빠르지만 같은 크기에서 화질이 낮습니다. 품질 모드는 Apple Silicon에서만 동작합니다.
              </div>
            )}
          </div>

          {isVt && (
            <LabeledRange
              label="VideoToolbox 품질"
              value={options.vtQuality ?? DEFAULT_VT_QUALITY}
              min={1}
              max={100}
              step={1}
              unit=""
              onChange={(v) => onChange({ ...options, vtQuality: v })}
            />
          )}

          {!isVt && (
            <div>
              <label className="flex justify-between mb-1 text-slate-300">
                <span>속도</span>
              </label>
              <select
                value={speed}
                onChange={(e) => {
                  const preset = SPEED_PRESETS[e.target.value as SpeedChoice];
                  if (preset) onChange({ ...options, preset });
                }}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-2 text-slate-100"
              >
                <option value="small">용량 우선 (veryslow, 가장 느림, 기본)</option>
                <option value="fast">속도 우선 (slow)</option>
                {speed === "custom" && <option value="custom">직접 고름 ({options.preset})</option>}
              </select>
              <div className="text-[11px] text-slate-400 mt-1">
                속도 우선은 용량 우선보다 2~4배쯤 빠르고, 파일은 1~9% 커집니다. 화질 차이는 거의 없습니다. 공개 영상 4개로 잰
                값이라 영상과 컴퓨터에 따라 다릅니다.
              </div>
            </div>
          )}

          <div className={`grid grid-cols-2 gap-4 ${isVt ? "opacity-40 pointer-events-none" : ""}`}>
            <LabeledRange
              label="CRF"
              value={options.crf}
              min={12}
              max={40}
              step={1}
              unit=""
              onChange={(v) => onChange({ ...options, crf: v })}
            />
            <div>
              <label className="flex justify-between mb-1 text-slate-300">
                <span>Preset</span>
                <span className="text-slate-200 capitalize">{options.preset}</span>
              </label>
              <select
                value={options.preset}
                onChange={(e) => onChange({ ...options, preset: e.target.value })}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-2 text-slate-100"
              >
                {X265_PRESETS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <LabeledRange
              label="Threads (0 = 자동)"
              value={options.threads}
              min={0}
              max={32}
              step={1}
              unit=""
              onChange={(v) => onChange({ ...options, threads: v })}
            />
            <LabeledRange
              label="nice 값"
              value={options.nice}
              min={-20}
              max={19}
              step={1}
              unit=""
              onChange={(v) => onChange({ ...options, nice: v })}
            />
          </div>

          <div className={isVt ? "opacity-40 pointer-events-none" : ""}>
            <label className="flex justify-between mb-1 text-slate-300">
              <span>x265 params</span>
            </label>
            <textarea
              value={options.x265Params}
              onChange={(e) => onChange({ ...options, x265Params: e.target.value })}
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-2 text-slate-100 text-xs"
              rows={3}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <ToggleField
              label="HVC1 태그"
              checked={options.tagHvc1}
              onChange={(checked) => onChange({ ...options, tagHvc1: checked })}
            />
            <ToggleField
              label="메타데이터 복사"
              checked={options.copyMetadata}
              onChange={(checked) => onChange({ ...options, copyMetadata: checked })}
            />
            <ToggleField
              label="파일 생성/수정시간을 촬영일로 덮기"
              checked={options.copyTimestamps}
              onChange={(checked) => onChange({ ...options, copyTimestamps: checked })}
              fullWidth
            />
            <ToggleField
              label="caffeinate 활성화(잠자기 방지)"
              checked={options.runCaffeinate}
              onChange={(checked) => onChange({ ...options, runCaffeinate: checked })}
              fullWidth
            />
          </div>

          <div>
            <label className="flex justify-between mb-1 text-slate-300">
              <span>출력 파일 postfix</span>
              <span className="text-slate-200">{options.outputPostfix}</span>
            </label>
            <input
              type="text"
              value={options.outputPostfix}
              onChange={(e) => onChange({ ...options, outputPostfix: e.target.value })}
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-100"
              placeholder="_ffp"
            />
            <div className="text-[11px] text-slate-500 mt-1">
              원본 파일명 뒤에 붙습니다. 확장자는 원본과 동일하게 유지됩니다.
            </div>
          </div>

          <div className="pt-2 text-xs text-slate-500">
            옵션은 현재 실행 중인 작업 이후부터 적용됩니다. FFmpeg 고급 옵션은 필요 시 직접 조정하세요.
          </div>
        </div>
      </div>
    </div>
  );
};

const LabeledRange = ({
  label,
  value,
  onChange,
  min,
  max,
  step,
  unit
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
}) => (
  <div>
    <label className="flex justify-between mb-1 text-slate-300">
      <span>{label}</span>
      <span className="text-slate-200">
        {value}
        {unit}
      </span>
    </label>
    <input
      type="range"
      min={min}
      max={max}
      step={step ?? 1}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full"
    />
  </div>
);

const ToggleField = ({
  label,
  checked,
  onChange,
  fullWidth
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  fullWidth?: boolean;
}) => (
  <div className={`${fullWidth ? "col-span-2" : ""} flex items-center justify-between`}>
    <label className="text-slate-300">{label}</label>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="w-5 h-5 accent-emerald-500"
    />
  </div>
);
