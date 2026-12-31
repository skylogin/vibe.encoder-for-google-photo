import React, { memo, useMemo } from "react";
import type { UiJob } from "../types.js";
import { ProgressBar } from "./ProgressBar.js";
import { isKeptOriginal } from "../../../common/sizeLimit.js";
import { planTextOf } from "../jobText.js";
import { FileText, Info, LogOut, X, ArrowUpDown, ListChecks } from "lucide-react";

const stateColor: Record<string, string> = {
  queued: "text-amber-300 bg-amber-400/10 border-amber-500/30",
  analyzing: "text-violet-300 bg-violet-400/10 border-violet-500/30",
  running: "text-emerald-300 bg-emerald-400/10 border-emerald-500/30",
  postprocess: "text-sky-300 bg-sky-400/10 border-sky-500/30",
  verifying: "text-blue-300 bg-blue-400/10 border-blue-500/30",
  done: "text-emerald-200 bg-emerald-500/10 border-emerald-500/40",
  failed: "text-rose-200 bg-rose-500/10 border-rose-500/40",
  canceled: "text-slate-400 bg-slate-700/30 border-slate-600/40"
};

export const QueueList = ({
  jobs,
  onOpenLog,
  onCancel,
  onDelete,
  onShowMetadata,
  onCompare,
  onReorder
}: {
  jobs: UiJob[];
  onOpenLog?: (id: string) => void;
  onCancel?: (id: string) => void;
  onDelete?: (id: string) => void;
  onShowMetadata?: (path: string) => void;
  onCompare?: (job: UiJob) => void;
  onReorder?: (ids: string[]) => void;
}) => {
  const hasActive = jobs.some((j) =>
    ["analyzing", "running", "postprocess", "verifying", "canceling"].includes(j.state)
  );
  const allDone = jobs.length > 0 && jobs.every((j) => j.state === "done");
  const statusLabel = hasActive ? "진행중" : allDone ? "완료" : "대기중";
  // 대기 순서는 목록 전체에서 한 번만 계산한다.
  // 진행률만 바뀌면 같은 배열을 유지해 행이 다시 그려지지 않게 한다.
  const queuedKey = jobs
    .filter((j) => j.state === "queued")
    .map((j) => j.id)
    .join("\u0000");
  const queuedOrder = useMemo(() => (queuedKey ? queuedKey.split("\u0000") : []), [queuedKey]);

  return (
    <section className="border border-slate-800 rounded-2xl bg-slate-900/80 shadow-lg shadow-slate-900/40 w-full overflow-visible flex flex-col h-[60vh]">
      <div className="px-5 py-3 border-b border-slate-800 flex justify-between items-center">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-200 inline-flex items-center gap-2">
            <ListChecks size={14} />
            대기 큐
          </span>
          <span className="text-xs text-slate-500 ml-2 inline-flex items-center gap-1">
            <ArrowUpDown size={12} />
            [{statusLabel}]
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400">{jobs.length} files</span>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800">
        {jobs.length === 0 && (
          <div className="p-6 text-sm text-slate-500 flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg border border-slate-800 flex items-center justify-center text-slate-500">
              ⇧
            </div>
            대기 중인 파일이 없습니다. 상단 영역에 파일을 추가하세요.
          </div>
        )}
        {jobs.map((job) => (
          <QueueRow
            key={job.id}
            job={job}
            onOpenLog={onOpenLog}
            onCancel={onCancel}
            onDelete={onDelete}
            onShowMetadata={onShowMetadata}
            onCompare={onCompare}
            onReorder={onReorder}
            queuedOrder={queuedOrder}
          />
        ))}
      </div>
    </section>
  );
};

// 진행률이 바뀐 행만 다시 그린다.
const QueueRow = memo(function QueueRow({
  job,
  onOpenLog,
  onCancel,
  onDelete,
  onShowMetadata,
  onCompare,
  onReorder,
  queuedOrder
}: {
  job: UiJob;
  onOpenLog?: (id: string) => void;
  onCancel?: (id: string) => void;
  onDelete?: (id: string) => void;
  onShowMetadata?: (path: string) => void;
  onCompare?: (job: UiJob) => void;
  onReorder?: (ids: string[]) => void;
  queuedOrder: string[];
}) {
  const percent = job.progress?.percent ?? 0;
  const etaMs =
    job.state === "done" || job.state === "failed" || job.state === "canceled"
      ? undefined
      : job.progress?.etaMs;
  const stateStyle = stateColor[job.state] ?? "text-slate-200 bg-slate-800 border-slate-700";
  const kept = isKeptOriginal(job);
  const planText = planTextOf(job);
  return (
    <div
      className="px-5 py-4 text-sm"
      draggable={job.state === "queued"}
      onDragStart={(e) => handleDragStart(e, job)}
      onDragOver={(e) => handleDragOver(e, job)}
      onDrop={(e) => handleDrop(e, job, queuedOrder, onReorder)}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-100 truncate max-w-[360px]">
              {job.displayName}
            </span>
            <span className={`text-[11px] px-2 py-0.5 rounded-full border ${stateStyle}`}>
              {kept ? "원본 유지" : job.state}
            </span>
          </div>
          <div className="text-xs text-slate-500 truncate max-w-[420px]">
            {job.inputPath}
          </div>
          {planText && (
            <div className="text-xs text-slate-400 truncate max-w-[420px]" title={planText}>
              {planText}
            </div>
          )}
          {job.warnings?.map((warning) => (
            <div key={warning} className="text-xs text-amber-300 truncate max-w-[420px]" title={warning}>
              주의: {warning}
            </div>
          ))}
        </div>
        <div className="w-56 flex-shrink-0">
          <ProgressBar percent={percent} />
          <div className="text-[11px] text-slate-500 text-right mt-1">
            {percent.toFixed(1)}% {etaMs !== undefined ? `· 남은시간 ${formatEta(etaMs)}` : ""}
          </div>
        </div>
        <div className="flex items-center gap-2 overflow-visible flex-wrap justify-end flex-shrink-0 w-[260px] max-w-full">
          {renderActions(job, {
            onOpenLog,
            onCancel,
            onDelete,
            onShowMetadata,
            onCompare
          })}
        </div>
      </div>
    </div>
  );
});

const formatEta = (etaMs: number) => {
  const totalSec = Math.round(etaMs / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, "0")}`;
};

const renderActions = (
  job: UiJob,
  handlers: {
    onOpenLog?: (id: string) => void;
    onCancel?: (id: string) => void;
    onDelete?: (id: string) => void;
    onShowMetadata?: (path: string) => void;
    onCompare?: (job: UiJob) => void;
  }
) => {
  const btnClass =
    "text-xs px-2 py-1 rounded-lg border transition relative group disabled:cursor-not-allowed disabled:opacity-50 disabled:border-slate-800 disabled:text-slate-500";
  const metaBtn = handlers.onShowMetadata && (
    <IconButton
      key="meta"
      className={`${btnClass} border-slate-700 text-slate-300 hover:border-slate-500`}
      label="상세정보"
      onClick={() => handlers.onShowMetadata?.(job.inputPath)}
      icon={<Info size={14} />}
    />
  );
  const resultMetaBtn =
    handlers.onShowMetadata &&
    !isKeptOriginal(job) &&
    (job.state === "done" || job.state === "failed") && (
      <IconButton
        key="metaOut"
        className={`${btnClass} border-emerald-700 text-emerald-200 hover:border-emerald-500`}
        label="결과물 상세정보"
        onClick={() => handlers.onShowMetadata?.(job.outputPath)}
        icon={<Info size={14} />}
      />
    );
  const logBtn = (
    <IconButton
      key="log"
      className={`${btnClass} border-slate-700 text-slate-300 hover:border-slate-500`}
      label="로그 보기"
      onClick={() => handlers.onOpenLog?.(job.id)}
      icon={<FileText size={14} />}
    />
  );
  const cancelBtn = (
    <IconButton
      key="cancel"
      className={`${btnClass} border-rose-700 text-rose-200 hover:border-rose-500`}
      label="중단"
      onClick={() => handlers.onCancel?.(job.id)}
      disabled={
        job.state === "done" ||
        job.state === "failed" ||
        job.state === "canceled" ||
        job.state === "canceling"
      }
      icon={<X size={14} />}
    />
  );
  const deleteBtn = (
    <IconButton
      key="delete"
      className={`${btnClass} border-slate-700 text-slate-300 hover:border-slate-500`}
      label="삭제"
      onClick={() => handlers.onDelete?.(job.id)}
      disabled={job.state === "canceling"}
      icon={<LogOut size={14} />}
    />
  );
  const compareBtn =
    handlers.onCompare &&
    !isKeptOriginal(job) &&
    (job.state === "done" || job.state === "failed") ? (
      <IconButton
        key="compare"
        className={`${btnClass} border-sky-700 text-sky-200 hover:border-sky-500`}
        label="원본/결과물 비교"
        onClick={() => handlers.onCompare?.(job)}
        icon={<FileText size={14} />}
      />
    ) : null;

  if (job.state === "canceled")
    return (
      <>
        {metaBtn}
        {logBtn}
        {deleteBtn}
      </>
    );
  if (job.state === "queued")
    return (
      <>
        {metaBtn}
        {deleteBtn}
      </>
    );
  if (["analyzing", "running", "postprocess", "verifying"].includes(job.state))
    return (
      <>
        {metaBtn}
        {logBtn}
        {cancelBtn}
      </>
    );
  return (
    <>
      {metaBtn}
      {resultMetaBtn}
      {compareBtn}
      {logBtn}
      {deleteBtn}
    </>
  );
};

const IconButton = ({
  icon,
  label,
  className,
  onClick,
  disabled
}: {
  icon: React.ReactNode;
  label: string;
  className?: string;
  onClick?: () => void;
  disabled?: boolean;
}) => (
  <button
    className={`${className ?? ""} relative group text-xs px-2 py-1 rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-50 disabled:border-slate-800 disabled:text-slate-500`}
    onClick={onClick}
    disabled={disabled}
  >
    {icon}
    <span className="pointer-events-none absolute top-full mt-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-100 opacity-0 group-hover:opacity-100 transition drop-shadow-lg z-[999]">
      {label}
    </span>
  </button>
);

const handleDragStart = (e: React.DragEvent<HTMLDivElement>, job: UiJob) => {
  if (job.state !== "queued") return;
  e.dataTransfer.setData("text/plain", job.id);
  e.dataTransfer.effectAllowed = "move";
};

const handleDragOver = (e: React.DragEvent<HTMLDivElement>, job: UiJob) => {
  if (job.state !== "queued") return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
};

const handleDrop = (
  e: React.DragEvent<HTMLDivElement>,
  targetJob: UiJob,
  queuedOrder: string[],
  onReorder?: (ids: string[]) => void
) => {
  if (targetJob.state !== "queued") return;
  e.preventDefault();
  const sourceId = e.dataTransfer.getData("text/plain");
  if (!sourceId || sourceId === targetJob.id) return;
  const current = queuedOrder.filter(Boolean);
  const sourceIdx = current.indexOf(sourceId);
  const targetIdx = current.indexOf(targetJob.id);
  if (sourceIdx === -1 || targetIdx === -1) return;
  current.splice(sourceIdx, 1);
  current.splice(targetIdx, 0, sourceId);
  onReorder?.(current);
};
