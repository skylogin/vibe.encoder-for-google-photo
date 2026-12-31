import React, { memo, useMemo } from "react";
import type { UiJob } from "../types.js";
import { ProgressBar } from "./ProgressBar.js";
import { isKeptOriginal } from "../../../common/sizeLimit.js";
import { estimateRemainingMs, formatDuration } from "../../../common/timeEstimate.js";
import { savingTextOf, totalSavingText } from "../../../common/savings.js";
import { isClearable, pausedTextOf, planTextOf, STATE_LABEL } from "../jobText.js";
import { FileText, FolderOpen, Info, ListChecks, Pause, Play, RotateCcw, Trash2, X } from "lucide-react";

const stateColor: Record<string, string> = {
  queued: "text-amber-300 bg-amber-400/10 border-amber-500/30",
  analyzing: "text-violet-300 bg-violet-400/10 border-violet-500/30",
  running: "text-emerald-300 bg-emerald-400/10 border-emerald-500/30",
  postprocess: "text-sky-300 bg-sky-400/10 border-sky-500/30",
  verifying: "text-blue-300 bg-blue-400/10 border-blue-500/30",
  done: "text-emerald-200 bg-emerald-500/10 border-emerald-500/40",
  failed: "text-rose-200 bg-rose-500/10 border-rose-500/40",
  canceled: "text-slate-400 bg-slate-700/30 border-slate-600/40",
  canceling: "text-slate-300 bg-slate-700/30 border-slate-600/40"
};

export const QueueList = ({
  jobs,
  paused,
  onTogglePaused,
  onRetry,
  onOpenLog,
  onCancel,
  onDelete,
  onShowMetadata,
  onCompare,
  onReveal,
  onReorder,
  onClearFinished
}: {
  jobs: UiJob[];
  paused: boolean;
  onTogglePaused: () => void;
  onRetry?: (job: UiJob) => void;
  onOpenLog?: (id: string) => void;
  onCancel?: (id: string) => void;
  onDelete?: (id: string) => void;
  onShowMetadata?: (path: string) => void;
  onCompare?: (job: UiJob) => void;
  onReveal?: (id: string) => void;
  onReorder?: (ids: string[]) => void;
  onClearFinished: () => void;
}) => {
  const hasActive = jobs.some((j) =>
    ["analyzing", "running", "postprocess", "verifying", "canceling"].includes(j.state)
  );
  const allDone = jobs.length > 0 && jobs.every((j) => j.state === "done");
  const statusLabel = hasActive ? "진행 중" : paused ? "일시정지" : allDone ? "완료" : "대기 중";
  const totalSaving = totalSavingText(jobs);
  // 대기 중인 영상이 없으면 영상 옆의 남은 시간과 같아서 보이지 않는다. 멈춘 동안은 알 수 없다.
  const remainingMs =
    !paused && jobs.some((j) => j.state === "queued") ? estimateRemainingMs(jobs, Date.now()) : null;
  // 대기 순서는 목록 전체에서 한 번만 계산한다.
  // 진행률만 바뀌면 같은 배열을 유지해 행이 다시 그려지지 않게 한다.
  const queuedKey = jobs
    .filter((j) => j.state === "queued")
    .map((j) => j.id)
    .join("\u0000");
  const queuedOrder = useMemo(() => (queuedKey ? queuedKey.split("\u0000") : []), [queuedKey]);

  return (
    <section className="border border-slate-800 rounded-2xl bg-slate-900/80 shadow-lg shadow-slate-900/40 w-full overflow-visible flex flex-col h-full min-h-0">
      <div className="px-5 py-3 border-b border-slate-800 flex flex-wrap justify-between items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-200 inline-flex items-center gap-2">
            <ListChecks size={14} />
            대기 큐
          </span>
          <span className="text-xs text-slate-500">{statusLabel}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {remainingMs !== null && (
            <span
              className="text-xs text-sky-300"
              title="지금까지 걸린 시간과 남은 영상의 크기로 어림한 값입니다"
            >
              전체 약 {formatDuration(remainingMs)} 남음
            </span>
          )}
          {totalSaving && <span className="text-xs text-emerald-300">{totalSaving}</span>}
          <span className="text-xs text-slate-400">영상 {jobs.length}개</span>
          <button
            type="button"
            className="text-xs px-3 py-1 rounded-lg border border-slate-700 text-slate-300 hover:border-slate-500 inline-flex items-center gap-1 transition disabled:cursor-not-allowed disabled:opacity-50"
            onClick={onClearFinished}
            disabled={!jobs.some(isClearable)}
            title="완료하거나 취소한 항목을 목록에서만 지웁니다. 영상 파일은 그대로 둡니다"
          >
            <Trash2 size={12} />
            끝난 항목 지우기
          </button>
          <button
            type="button"
            className={`text-xs px-3 py-1 rounded-lg border inline-flex items-center gap-1 transition ${
              paused
                ? "border-emerald-600 text-emerald-200 hover:border-emerald-400"
                : "border-slate-700 text-slate-300 hover:border-slate-500"
            }`}
            onClick={onTogglePaused}
            title={paused ? "대기 중인 영상부터 이어서 합니다" : "지금 영상은 끝까지 하고, 다음 영상부터 멈춥니다"}
          >
            {paused ? <Play size={12} /> : <Pause size={12} />}
            {paused ? "다시 시작" : "일시정지"}
          </button>
        </div>
      </div>
      {paused && (
        <p className="px-5 py-2 text-xs text-amber-300 bg-amber-400/5 border-b border-slate-800" role="status">
          {pausedTextOf(hasActive)}
        </p>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-800">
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
            onReveal={onReveal}
            onRetry={onRetry}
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
  onReveal,
  onRetry,
  onReorder,
  queuedOrder
}: {
  job: UiJob;
  onOpenLog?: (id: string) => void;
  onCancel?: (id: string) => void;
  onDelete?: (id: string) => void;
  onShowMetadata?: (path: string) => void;
  onCompare?: (job: UiJob) => void;
  onReveal?: (id: string) => void;
  onRetry?: (job: UiJob) => void;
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
  const savingText = savingTextOf(job);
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
            <span className="font-semibold text-slate-100 truncate">
              {job.displayName}
            </span>
            <span className={`text-[11px] px-2 py-0.5 rounded-full border whitespace-nowrap ${stateStyle}`}>
              {kept ? "원본 유지" : STATE_LABEL[job.state]}
            </span>
          </div>
          <div className="text-xs text-slate-500 truncate">
            {job.inputPath}
          </div>
          {planText && (
            <div className="text-xs text-slate-400 truncate" title={planText}>
              {planText}
            </div>
          )}
          {savingText && <div className="text-xs text-emerald-300">{savingText}</div>}
          {job.state === "failed" && job.error && (
            <div className="text-xs text-rose-300 truncate" title={job.error}>
              {job.error}
            </div>
          )}
          {job.warnings?.map((warning) => (
            <div key={warning} className="text-xs text-amber-300 truncate" title={warning}>
              주의: {warning}
            </div>
          ))}
        </div>
        <div className="w-56 flex-shrink-0">
          {kept ? (
            // 100%로 보이면 새 파일이 생긴 것으로 오해한다.
            <div className="text-xs text-slate-300 text-right">새 파일 없음 · 원본 그대로</div>
          ) : (
            <>
              <ProgressBar percent={percent} />
              <div className="text-[11px] text-slate-500 text-right mt-1">
                {percent.toFixed(1)}% {etaMs !== undefined ? `· ${formatDuration(etaMs)} 남음` : ""}
              </div>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 overflow-visible flex-wrap justify-end flex-shrink-0 w-[260px] max-w-full">
          {renderActions(job, {
            onOpenLog,
            onCancel,
            onDelete,
            onShowMetadata,
            onCompare,
            onReveal,
            onRetry
          })}
        </div>
      </div>
    </div>
  );
});

const renderActions = (
  job: UiJob,
  handlers: {
    onOpenLog?: (id: string) => void;
    onCancel?: (id: string) => void;
    onDelete?: (id: string) => void;
    onShowMetadata?: (path: string) => void;
    onCompare?: (job: UiJob) => void;
    onReveal?: (id: string) => void;
    onRetry?: (job: UiJob) => void;
  }
) => {
  const btnClass =
    "text-xs px-2 py-1 rounded-lg border transition relative group disabled:cursor-not-allowed disabled:opacity-50 disabled:border-slate-800 disabled:text-slate-500";
  // 실패한 작업과 원본을 유지한 작업에는 결과물 파일이 없다.
  const hasOutput = job.state === "done" && !isKeptOriginal(job);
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
    hasOutput && (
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
      label="목록에서 지우기"
      onClick={() => handlers.onDelete?.(job.id)}
      disabled={job.state === "canceling"}
      icon={<Trash2 size={14} />}
    />
  );
  const compareBtn =
    handlers.onCompare && hasOutput ? (
      <IconButton
        key="compare"
        className={`${btnClass} border-sky-700 text-sky-200 hover:border-sky-500`}
        label="원본/결과물 비교"
        onClick={() => handlers.onCompare?.(job)}
        icon={<FileText size={14} />}
      />
    ) : null;

  const revealBtn = handlers.onReveal && (
    <IconButton
      key="reveal"
      className={`${btnClass} border-slate-700 text-slate-300 hover:border-slate-500`}
      label={hasOutput ? "결과물 위치 열기" : "원본 위치 열기"}
      onClick={() => handlers.onReveal?.(job.id)}
      icon={<FolderOpen size={14} />}
    />
  );

  const retryBtn = handlers.onRetry && (
    <IconButton
      key="retry"
      className={`${btnClass} border-amber-700 text-amber-200 hover:border-amber-500`}
      label="다시 시도"
      onClick={() => handlers.onRetry?.(job)}
      icon={<RotateCcw size={14} />}
    />
  );

  if (job.state === "canceled" || job.state === "failed")
    return (
      <>
        {revealBtn}
        {metaBtn}
        {logBtn}
        {retryBtn}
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
      {revealBtn}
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
