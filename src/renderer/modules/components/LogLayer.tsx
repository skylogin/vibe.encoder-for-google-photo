import { useEffect, useRef, useState } from "react";
import type { UiJob } from "../types.js";

export const LogLayer = ({
  job,
  onClose,
  logLines
}: {
  job: UiJob | null;
  onClose: () => void;
  logLines: string[];
}) => {
  // 훅은 조기 return보다 먼저 호출한다(훅 규칙).
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [expandedLatest, setExpandedLatest] = useState(false);
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    box.scrollTop = box.scrollHeight;
  }, [logLines]);
  if (!job) return null;
  const latest = logLines[logLines.length - 1];
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-[720px] max-h-[82vh] shadow-xl flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div>
            <div className="text-sm font-semibold text-slate-100">로그 · {job.displayName}</div>
            <div className="text-xs text-slate-500 truncate max-w-[520px]">{job.inputPath}</div>
          </div>
          <button className="text-slate-400 hover:text-slate-200" onClick={onClose}>
            닫기
          </button>
        </div>
        <div
          ref={scrollRef}
          className="flex-1 overflow-auto px-4 py-3 space-y-2 text-xs text-slate-200 font-mono bg-slate-950/60 pb-8 pr-3"
        >
          {logLines.length === 0 && <div className="text-slate-500">로그가 없습니다.</div>}
          {logLines.map((line, idx) => (
            <div
              key={`${job.id}-log-${idx}`}
              className="whitespace-pre-wrap leading-relaxed flex gap-2"
            >
              <span className="text-slate-500 min-w-[36px] text-right">{idx + 1}</span>
              <span>{line}</span>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="px-4 py-2 border-t border-slate-800 text-xs text-emerald-300 font-mono bg-slate-950/80 flex-shrink-0 text-left hover:bg-slate-900 transition"
          onClick={() => setExpandedLatest((v) => !v)}
          title="클릭하여 전체 보기"
        >
          <div className="truncate">{latest ?? "로그 대기 중"}</div>
          {expandedLatest && latest && (
            <div className="mt-1 whitespace-pre-wrap text-slate-100">{latest}</div>
          )}
        </button>
      </div>
    </div>
  );
};
