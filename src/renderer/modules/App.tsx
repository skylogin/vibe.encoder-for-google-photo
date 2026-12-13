import { useCallback, useEffect, useRef, useState } from "react";
import type { UiJob, UiOptions } from "./types.js";
import { summarizeSkipped, VIDEO_EXTENSIONS } from "../../common/inputFilter.js";
import { createQueuedJobs } from "./enqueue.js";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { buildDiff, type MetadataDiffRow } from "../../common/metadataDiff.js";
import { appendCapped, LOG_VIEW_LIMIT, mergeLogLines } from "./logLines.js";
import { mergeWithMainJobs } from "./jobList.js";
import { HeaderBar } from "./components/HeaderBar.js";
import { DropZone } from "./components/DropZone.js";
import { QueueList } from "./components/QueueList.js";
import { OptionsLayer } from "./components/OptionsLayer.js";
import { MetadataLayer } from "./components/MetadataLayer.js";
import { MetadataDiffLayer } from "./components/MetadataDiffLayer.js";

export const App = () => {
  const [jobs, setJobs] = useState<UiJob[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [options, setOptions] = useSavedOptions();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [logViewerJobId, setLogViewerJobId] = useState<string | null>(null);
  const [logLines, setLogLines] = useState<string[]>([]);
  // 로그 팝업이 열린 작업 id. IPC 핸들러가 최신 값을 읽도록 ref로 둔다.
  const logViewerRef = useRef<string | null>(null);
  logViewerRef.current = logViewerJobId;
  const [metaTarget, setMetaTarget] = useState<string | null>(null);
  const [metaData, setMetaData] = useState<Record<string, unknown> | null>(null);
  const [diffJobId, setDiffJobId] = useState<string | null>(null);
  const [diffRows, setDiffRows] = useState<MetadataDiffRow[]>([]);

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

  const [inputNotice, setInputNotice] = useState<string | null>(null);

  const enqueue = (newJobs: UiJob[]) => {
    setJobs((prev) => [...prev, ...newJobs]);
    newJobs.forEach((job) => {
      window.encoderApi
        ?.addJob({ id: job.id, inputPath: job.inputPath, encodeOptions: job.encodeOptions ?? options })
        .catch((error: unknown) => {
          // main이 요청을 거부하면 화면에 실패로 표시한다.
          const message = error instanceof Error ? error.message : String(error);
          setJobs((prev) =>
            prev.map((j) => (j.id === job.id ? { ...j, state: "failed", error: message } : j))
          );
        });
    });
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const api = window.encoderApi;
    // 경로를 얻지 못하면 파일 이름만 남는다. main이 절대 경로가 아니라며 거부하고, 화면에 실패로 보인다.
    const paths = Array.from(files).map((file) => api?.getPathForFile(file) || file.name);
    const absolute = paths.filter((p) => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p));
    const unresolved = paths.filter((p) => !absolute.includes(p));

    let accepted = unresolved;
    try {
      // 폴더를 펼치고 영상이 아닌 파일·결과물·임시 파일을 뺀다.
      const resolved = absolute.length
        ? await api?.resolveInputs(absolute, options.outputPostfix)
        : undefined;
      accepted = [...(resolved?.files ?? absolute), ...unresolved];
      const skipped = resolved?.skipped ?? [];
      setInputNotice(
        skipped.length
          ? `${skipped.length}개는 넣지 않았습니다: ${summarizeSkipped(skipped)}`
          : accepted.length === 0
            ? "넣을 영상 파일이 없습니다."
            : null
      );
    } catch (error: unknown) {
      // 거르기에 실패하면 모두 넣는다. main이 파일마다 다시 검사해 맞지 않는 파일은 실패로 보인다.
      console.warn("[input] resolveInputs 실패", error);
      accepted = paths;
    }
    enqueue(createQueuedJobs(accepted, options));
  };

  const onAttachClick = () => {
    fileInputRef.current?.click();
  };

  // 로그 줄은 jobs 상태에 넣지 않는다. 팝업이 열린 작업의 줄만 화면 상태로 둔다.
  const appendLiveLog = useCallback((id: string, message: string) => {
    if (logViewerRef.current !== id) return;
    setLogLines((prev) => appendCapped(prev, message, LOG_VIEW_LIMIT));
  }, []);

  useIpcStatus(setJobs, appendLiveLog);
  useRestoreJobs(setJobs);
  usePreventWindowDrop();

  const openLog = useCallback(async (id: string) => {
    setLogViewerJobId(id);
    setLogLines([]);
    // 파일에서 한 번 읽는다. 이후 줄은 job:log 이벤트로 덧붙인다.
    const lines = (await window.encoderApi?.getJobLog(id)) ?? [];
    if (logViewerRef.current === id) {
      setLogLines((live) => mergeLogLines(lines, live, LOG_VIEW_LIMIT));
    }
  }, []);

  const deleteJob = useCallback((id: string) => {
    window.encoderApi?.deleteJob(id);
    setJobs((prev) => prev.filter((j) => j.id !== id));
  }, []);

  const cancelJob = useCallback((id: string) => {
    window.encoderApi?.cancelJob(id);
  }, []);

  const showMetadata = useCallback((path: string) => setMetaTarget(path), []);

  const openDiff = useCallback(async (job: UiJob) => {
    // 원본과 결과물 메타를 exiftool 한 번으로 읽는다.
    const pair = await window.encoderApi?.compareMetadata(job.inputPath, job.outputPath);
    setDiffJobId(job.id);
    setDiffRows(buildDiff(pair?.source ?? {}, pair?.encoded ?? {}));
  }, []);

  const reorder = useCallback((ids: string[]) => {
    setJobs((prev) => reorderQueuedLocal(prev, ids));
    window.encoderApi?.reorderQueue(ids);
  }, []);

  return (
    <div className="h-screen max-h-screen overflow-hidden bg-slate-950 text-slate-100 font-sans p-6 flex flex-col">
      <HeaderBar onOpenOptions={() => setOptionsOpen(true)} />

      <div className="grid gap-4 flex-1" style={{ gridTemplateRows: "auto 1fr" }}>
        <div className="flex flex-col gap-2">
          <DropZone onFiles={(files) => void handleFiles(files)} onAttach={onAttachClick} />
          {inputNotice && (
            <p className="text-xs text-amber-300" role="status">
              {inputNotice}
            </p>
          )}
          <input
            type="file"
            multiple
            accept={[...VIDEO_EXTENSIONS].join(",")}
            ref={fileInputRef}
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              // 같은 파일을 다시 골라도 change가 일어나게 비운다.
              e.target.value = "";
            }}
          />
        </div>

        <div className="w-full min-h-0">
          <QueueList
            jobs={jobs}
            onOpenLog={openLog}
            onCancel={cancelJob}
            onDelete={deleteJob}
            onShowMetadata={showMetadata}
            onCompare={openDiff}
            onReorder={reorder}
          />
        </div>
      </div>

      {optionsOpen && (
        <OptionsLayer
          options={options}
          onClose={() => setOptionsOpen(false)}
          onChange={setOptions}
          onReset={() => setOptions({ ...DEFAULT_ENCODE_OPTIONS })}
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

const useIpcStatus = (
  setJobs: (jobs: UiJob[] | ((prev: UiJob[]) => UiJob[])) => void,
  onLogLine: (id: string, message: string) => void
) => {
  useEffect(() => {
    const api = window.encoderApi;
    if (!api) return;
    const unsubscribers = [
      api.onStatus((updated) => {
        setJobs((prev) =>
          prev.map((job) => (job.id === updated.id ? { ...job, ...updated } : job))
        );
      }),
      api.onProgress((updated) => {
        setJobs((prev) =>
          prev.map((job) => (job.id === updated.id ? { ...job, progress: updated.progress } : job))
        );
      }),
      api.onLog((payload) => onLogLine(payload.id, payload.message))
    ];
    // 다시 실행되거나 화면이 내려가면 구독을 끊는다. 개발 모드에서 이벤트가 두 번 오지 않는다.
    return () => unsubscribers.forEach((off) => off());
  }, [setJobs, onLogLine]);
};

/**
 * 화면을 새로 열면 main의 작업 목록을 받아 되살린다.
 * 창을 닫았다 열거나 새로고침해도 진행 중인 작업이 목록에 남는다.
 */
const useRestoreJobs = (setJobs: (update: (prev: UiJob[]) => UiJob[]) => void) => {
  useEffect(() => {
    let active = true;
    window.encoderApi
      ?.listJobs()
      .then((fromMain) => {
        if (active) setJobs((prev) => mergeWithMainJobs(prev, fromMain));
      })
      .catch((error: unknown) => console.warn("[jobs] restore failed", error));
    return () => {
      active = false;
    };
  }, [setJobs]);
};

/**
 * 드롭 영역 밖에 파일을 놓아도 창이 그 파일로 넘어가지 않게 한다.
 * 드롭 영역은 자기 이벤트를 따로 처리한다.
 */
const usePreventWindowDrop = () => {
  useEffect(() => {
    const prevent = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);
};

/** 저장값이 바뀐 뒤 이 시간 동안 변경이 없으면 설정 파일에 쓴다. */
const SAVE_DELAY_MS = 500;

/**
 * 인코딩 옵션을 설정 파일에서 읽고, 바뀌면 저장한다.
 * 읽기 전에는 기본값을 쓴다. 읽기 전 값은 저장하지 않는다.
 */
const useSavedOptions = () => {
  const [options, setOptions] = useState<UiOptions>({ ...DEFAULT_ENCODE_OPTIONS });
  const loaded = useRef(false);

  useEffect(() => {
    let active = true;
    window.encoderApi
      ?.getEncodeOptions()
      .then((saved) => {
        if (active) setOptions(saved);
      })
      .catch((error: unknown) => console.warn("[options] load failed", error))
      .finally(() => {
        loaded.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    const timer = setTimeout(() => {
      window.encoderApi
        ?.setEncodeOptions(options)
        .catch((error: unknown) => console.warn("[options] save failed", error));
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [options]);

  return [options, setOptions] as const;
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
