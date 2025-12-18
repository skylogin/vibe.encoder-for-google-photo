import { useEffect, useMemo, useRef, useState } from "react";
import type { ProgressSnapshot, Job } from "../../common/types.js";
import type { UiJob, UiOptions } from "./types.js";
import { HeaderBar } from "./components/HeaderBar.js";
import { DropZone } from "./components/DropZone.js";
import { QueueList } from "./components/QueueList.js";
import { OptionsLayer } from "./components/OptionsLayer.js";
import { MetadataLayer } from "./components/MetadataLayer.js";
import { MetadataDiffLayer } from "./components/MetadataDiffLayer.js";

export const App = () => {
  const [jobs, setJobs] = useState<UiJob[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const defaultOptions: UiOptions = {
    crf: 24,
    preset: "veryslow",
    threads: 2,
    nice: 15,
    x265Params:
      "bframes=8:ref=6:rc-lookahead=60:aq-mode=3:aq-strength=1.2:psy-rd=2.0:psy-rdoq=1.0:rd=4.0",
    tagHvc1: true,
    copyMetadata: true,
    copyTimestamps: true,
    outputPostfix: "_ffp",
    runCaffeinate: true
  };
  const [options, setOptions] = useState<UiOptions>(defaultOptions);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [logViewerJobId, setLogViewerJobId] = useState<string | null>(null);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [metaTarget, setMetaTarget] = useState<string | null>(null);
  const [metaData, setMetaData] = useState<Record<string, unknown> | null>(null);
  const [diffJobId, setDiffJobId] = useState<string | null>(null);
  const [diffRows, setDiffRows] = useState<
    { key: string; source?: unknown; encoded?: unknown; status: "match" | "diff" | "missing" }[]
  >([]);

  // ESC로 레이어 닫기
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (optionsOpen) setOptionsOpen(false);
        if (logViewerJobId) setLogViewerJobId(null);
        if (metaTarget) {
          setMetaTarget(null);
          setMetaData(null);
        }
        if (diffJobId) {
          setDiffJobId(null);
          setDiffRows([]);
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [optionsOpen, logViewerJobId, metaTarget, diffJobId]);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const newJobs: UiJob[] = Array.from(files).map((file) => {
      const now = Date.now();
      const srcPath = (file as File & { path?: string }).path ?? file.name;
      const outputPath = buildOutputPath(srcPath, options.outputPostfix);
      return {
        id: `${now}-${file.name}`,
        inputPath: srcPath,
        outputPath,
        displayName: file.name,
        createdAt: now,
        updatedAt: now,
        state: "queued",
        progress: { percent: 0, outTimeMs: 0 },
        encodeOptions: { ...options }
      };
    });

    newJobs.forEach((job) => window.encoderApi?.addJob(job));
    setJobs((prev) => [...prev, ...newJobs]);
  };

  const onAttachClick = () => {
    fileInputRef.current?.click();
  };

  useIpcStatus(setJobs);

  const openLog = async (id: string) => {
    setLogViewerJobId(id);
    const lines = (await window.encoderApi?.getJobLog(id)) ?? [];
    setLogLines(lines);
  };

  const deleteJob = (id: string) => {
    window.encoderApi?.deleteJob(id);
    setJobs((prev) => prev.filter((j) => j.id !== id));
  };

  const openDiff = async (job: UiJob) => {
    const srcMeta = await window.encoderApi?.getMetadata(job.inputPath);
    const outMeta = await window.encoderApi?.getMetadata(job.outputPath);
    setDiffJobId(job.id);
    setDiffRows(buildDiff(srcMeta ?? {}, outMeta ?? {}));
  };

  useEffect(() => {
    if (!logViewerJobId) return;
    const job = jobs.find((j) => j.id === logViewerJobId);
    if (job?.logs) {
      setLogLines(job.logs);
    }
  }, [jobs, logViewerJobId]);

  useEffect(() => {
    const job = jobs.find((j) => j.id === logViewerJobId);
    if (job?.logs) {
      setLogLines(job.logs);
    }
  }, [jobs, logViewerJobId, jobs.length]);

  // 이벤트가 끊겨도 로그가 계속 들어오도록 주기적으로 갱신
  useEffect(() => {
    if (!logViewerJobId) return;
    const timer = setInterval(async () => {
      const fresh = await window.encoderApi?.getJobLog(logViewerJobId);
      if (fresh && fresh.length !== logLines.length) {
        setLogLines(fresh);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [logViewerJobId, logLines.length]);

  return (
    <div className="h-screen max-h-screen overflow-hidden bg-slate-950 text-slate-100 font-sans p-6 flex flex-col">
      <HeaderBar onOpenOptions={() => setOptionsOpen(true)} />

      <div className="grid gap-4 flex-1" style={{ gridTemplateRows: "auto 1fr" }}>
        <div className="flex flex-col gap-2">
          <DropZone onFiles={handleFiles} onAttach={onAttachClick} />
          <input
            type="file"
            multiple
            ref={fileInputRef}
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>

        <div className="w-full min-h-0">
          <QueueList
            jobs={jobs}
            onOpenLog={openLog}
            onCancel={(id) => window.encoderApi?.cancelJob(id)}
            onDelete={deleteJob}
            onShowMetadata={(path) => setMetaTarget(path)}
            onCompare={(job) => openDiff(job)}
            onReorder={(ids) => {
              setJobs((prev) => reorderQueuedLocal(prev, ids));
              window.encoderApi?.reorderQueue(ids);
            }}
          />
        </div>
      </div>

      {optionsOpen && (
        <OptionsLayer
          options={options}
          onClose={() => setOptionsOpen(false)}
          onChange={setOptions}
          onReset={() => setOptions(defaultOptions)}
        />
      )}

      {logViewerJobId && (
        <LogLayer
          job={jobs.find((j) => j.id === logViewerJobId) ?? null}
          logLines={logLines}
          onClose={() => setLogViewerJobId(null)}
        />
      )}

      {diffJobId && (
        <MetadataDiffLayer
          title="원본/결과물 비교"
          rows={diffRows}
          onClose={() => {
            setDiffJobId(null);
            setDiffRows([]);
          }}
        />
      )}

      {metaTarget && (
        <MetadataLayer
          title="파일 상세정보"
          path={metaTarget}
          data={metaData}
          onClose={() => {
            setMetaTarget(null);
            setMetaData(null);
          }}
          onLoad={async (path) => {
            const res = await window.encoderApi?.getMetadata(path);
            setMetaData(res ?? null);
          }}
        />
      )}
    </div>
  );
};

const reorderQueuedLocal = (jobs: UiJob[], idOrder: string[]) => {
  const queued = jobs.filter((j) => j.state === "queued");
  const map = new Map(queued.map((j) => [j.id, j]));
  const ordered: UiJob[] = [];
  idOrder.forEach((id) => {
    const found = map.get(id);
    if (found) {
      ordered.push(found);
      map.delete(id);
    }
  });
  map.forEach((job) => ordered.push(job));
  const nonQueued = jobs.filter((j) => j.state !== "queued");
  return [...nonQueued, ...ordered];
};

const useIpcStatus = (setJobs: (jobs: UiJob[] | ((prev: UiJob[]) => UiJob[])) => void) => {
  useEffect(() => {
    const statusHandler = (_event: unknown, updated: Job) => {
      setJobs((prev) =>
        prev.map((job) => (job.id === updated.id ? { ...job, ...updated } : job))
      );
    };
    const progressHandler = (
      _event: unknown,
      updated: { id: string; progress: ProgressSnapshot }
    ) => {
      setJobs((prev) =>
        prev.map((job) => (job.id === updated.id ? { ...job, progress: updated.progress } : job))
      );
    };
    const logHandler = (_event: unknown, payload: { id: string; message: string }) => {
      setJobs((prev) =>
        prev.map((job) =>
          job.id === payload.id ? { ...job, logs: [...(job.logs ?? []), payload.message] } : job
        )
      );
    };

    window.encoderApi?.onStatus(statusHandler as unknown as (event: unknown, payload: unknown) => void);
    window.encoderApi?.onProgress(
      progressHandler as unknown as (event: unknown, payload: unknown) => void
    );
    window.encoderApi?.onLog(logHandler as unknown as (event: unknown, payload: unknown) => void);
  }, [setJobs]);
};

// 최신 logs 상태를 팝업에 반영
const buildOutputPath = (inputPath: string, postfix: string) => {
  const lastDot = inputPath.lastIndexOf(".");
  if (lastDot === -1) return `${inputPath}${postfix}`;
  const base = inputPath.slice(0, lastDot);
  const ext = inputPath.slice(lastDot);
  return `${base}${postfix}${ext}`;
};

const buildDiff = (
  source: Record<string, unknown>,
  encoded: Record<string, unknown>
): { key: string; source?: unknown; encoded?: unknown; status: "match" | "diff" | "missing" }[] => {
  const keys = new Set([...Object.keys(source ?? {}), ...Object.keys(encoded ?? {})]);
  const rows: {
    key: string;
    source?: unknown;
    encoded?: unknown;
    status: "match" | "diff" | "missing";
  }[] = [];
  keys.forEach((key) => {
    const s = source?.[key];
    const e = encoded?.[key];
    let status: "match" | "diff" | "missing" = "match";
    if (s === undefined && e !== undefined) status = "missing";
    else if (s !== undefined && e === undefined) status = "missing";
    else if (JSON.stringify(s) !== JSON.stringify(e)) status = "diff";
    rows.push({ key, source: s, encoded: e, status });
  });
  return rows.sort((a, b) => a.key.localeCompare(b.key));
};

const LogLayer = ({
  job,
  onClose,
  logLines
}: {
  job: UiJob | null;
  onClose: () => void;
  logLines: string[];
}) => {
  if (!job) return null;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [expandedLatest, setExpandedLatest] = useState(false);
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    box.scrollTop = box.scrollHeight;
  }, [logLines]);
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
