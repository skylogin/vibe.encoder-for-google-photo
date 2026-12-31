import { useCallback, useEffect, useRef, useState } from "react";
import type { UiJob } from "./types.js";
import { describeSkipped, VIDEO_EXTENSIONS, type SkipReason } from "../../common/inputFilter.js";
import { createQueuedJobs } from "./enqueue.js";
import { mergeWithMainJobs } from "./jobList.js";
import { isClearable } from "./jobText.js";
import { reorderQueued } from "../../common/reorder.js";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { buildDiff, type MetadataDiffRow } from "../../common/metadataDiff.js";
import { appendCapped, LOG_VIEW_LIMIT, mergeLogLines } from "./logLines.js";
import {
  useIpcStatus,
  useMissingTools,
  usePaused,
  usePreventWindowDrop,
  useRestoreJobs,
  useSavedOptions
} from "./hooks.js";
import { missingToolsText } from "./toolText.js";
import { HeaderBar } from "./components/HeaderBar.js";
import { DropZone } from "./components/DropZone.js";
import { QueueList } from "./components/QueueList.js";
import { OptionsLayer } from "./components/OptionsLayer.js";
import { MetadataLayer } from "./components/MetadataLayer.js";
import { MetadataDiffLayer } from "./components/MetadataDiffLayer.js";
import { LogLayer } from "./components/LogLayer.js";

/** 뺐지만 사용자가 원하면 다시 넣을 수 있는 영상. */
interface Reusable {
  /** 결과물이 옆에 있는 원본. */
  converted: string[];
  /** 예전 postfix로 만든 결과물로 보이는 영상. */
  oldOutputs: string[];
  sizes: Record<string, number>;
}
const NOTHING_REUSABLE: Reusable = { converted: [], oldOutputs: [], sizes: {} };

export const App = () => {
  const [jobs, setJobs] = useState<UiJob[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [options, setOptions] = useSavedOptions();
  const [paused, togglePaused] = usePaused();
  const missingTools = missingToolsText(useMissingTools());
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
  const [reusable, setReusable] = useState(NOTHING_REUSABLE);

  /** main에 작업 추가를 요청한다. main이 거부하면 화면에 실패로 표시한다. */
  const requestAdd = useCallback((job: UiJob) => {
    window.encoderApi
      ?.addJob({
        id: job.id,
        inputPath: job.inputPath,
        encodeOptions: job.encodeOptions ?? { ...DEFAULT_ENCODE_OPTIONS }
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        setJobs((prev) =>
          prev.map((j) => (j.id === job.id ? { ...j, state: "failed", error: message } : j))
        );
      });
  }, []);

  const enqueue = (newJobs: UiJob[]) => {
    setJobs((prev) => [...prev, ...newJobs]);
    newJobs.forEach(requestAdd);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const api = window.encoderApi;
    // 경로를 얻지 못하면 파일 이름만 남는다. main이 절대 경로가 아니라며 거부하고, 화면에 실패로 보인다.
    const paths = Array.from(files).map((file) => api?.getPathForFile(file) || file.name);
    const absolute = paths.filter((p) => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p));
    const unresolved = paths.filter((p) => !absolute.includes(p));

    let accepted = unresolved;
    let sizes: Record<string, number> = {};
    try {
      // 폴더를 펼치고 영상이 아닌 파일·결과물·임시 파일을 뺀다.
      const resolved = absolute.length
        ? await api?.resolveInputs(absolute, options.outputPostfix)
        : undefined;
      accepted = [...(resolved?.files ?? absolute), ...unresolved];
      const skipped = resolved?.skipped ?? [];
      sizes = resolved?.sizes ?? {};
      const pathsOf = (reason: SkipReason) =>
        skipped.filter((s) => s.reason === reason).map((s) => s.path);
      setReusable({ converted: pathsOf("converted"), oldOutputs: pathsOf("old-output"), sizes });
      setInputNotice(
        skipped.length
          ? describeSkipped(skipped)
          : accepted.length === 0
            ? "넣을 영상 파일이 없습니다."
            : null
      );
    } catch (error: unknown) {
      // 거르기에 실패하면 모두 넣는다. main이 파일마다 다시 검사해 맞지 않는 파일은 실패로 보인다.
      console.warn("[input] resolveInputs 실패", error);
      accepted = paths;
      setInputNotice(null);
      setReusable(NOTHING_REUSABLE);
    }
    enqueue(createQueuedJobs(accepted, options, sizes));
  };

  /** 뺀 영상 중 한 종류를 넣는다. 다른 종류가 남아 있으면 안내를 그대로 둔다. */
  const addReusable = (kind: "converted" | "oldOutputs") => {
    enqueue(createQueuedJobs(reusable[kind], options, reusable.sizes));
    const rest = { ...reusable, [kind]: [] };
    setReusable(rest);
    if (rest.converted.length + rest.oldOutputs.length === 0) setInputNotice(null);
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

  const clearFinished = useCallback(() => {
    jobs.filter(isClearable).forEach((j) => window.encoderApi?.deleteJob(j.id));
    setJobs((prev) => prev.filter((j) => !isClearable(j)));
  }, [jobs]);

  const revealJob = useCallback(async (id: string) => {
    const found = await window.encoderApi?.revealJob(id);
    if (found !== false) return;
    setReusable(NOTHING_REUSABLE);
    setInputNotice("파일을 찾을 수 없습니다. 옮겼거나 지웠을 수 있습니다.");
  }, []);

  const cancelJob = useCallback((id: string) => {
    window.encoderApi?.cancelJob(id);
  }, []);

  const retryJob = useCallback(
    async (job: UiJob) => {
      const api = window.encoderApi;
      if (await api?.retryJob(job.id)) {
        // main이 대기 목록 끝으로 옮긴다. 화면도 같은 순서로 맞춘다.
        const fromMain = (await api?.listJobs()) ?? [];
        setJobs((prev) => mergeWithMainJobs(prev, fromMain));
        return;
      }
      // main이 거부해서 화면에만 있는 작업이다. 추가부터 다시 요청한다.
      setJobs((prev) => [
        ...prev.filter((j) => j.id !== job.id),
        { ...job, state: "queued", error: undefined }
      ]);
      requestAdd(job);
    },
    [requestAdd]
  );

  const showMetadata = useCallback((path: string) => setMetaTarget(path), []);

  const openDiff = useCallback(async (job: UiJob) => {
    // 원본과 결과물 메타를 exiftool 한 번으로 읽는다.
    const pair = await window.encoderApi?.compareMetadata(job.inputPath, job.outputPath);
    setDiffJobId(job.id);
    setDiffRows(buildDiff(pair?.source ?? {}, pair?.encoded ?? {}));
  }, []);

  const reorder = useCallback((ids: string[]) => {
    setJobs((prev) => reorderQueued(prev, ids));
    window.encoderApi?.reorderQueue(ids);
  }, []);

  return (
    <div className="h-screen max-h-screen overflow-hidden bg-slate-950 text-slate-100 font-sans p-6 flex flex-col">
      <HeaderBar onOpenOptions={() => setOptionsOpen(true)} />

      <div className="grid gap-4 flex-1 min-h-0" style={{ gridTemplateRows: "auto minmax(0, 1fr)" }}>
        <div className="flex flex-col gap-2">
          <DropZone
            compact={jobs.length > 0}
            onFiles={(files) => void handleFiles(files)}
            onAttach={onAttachClick}
          />
          {missingTools && (
            <p className="text-xs text-rose-300 select-text" role="alert">
              {missingTools}
            </p>
          )}
          {inputNotice && (
            <p className="text-xs text-amber-300" role="status">
              {inputNotice}
              {reusable.converted.length > 0 && (
                <button
                  type="button"
                  className="ml-2 underline underline-offset-2 hover:text-amber-200"
                  title="지금 옵션으로 새 결과물을 만듭니다. 이미 있는 결과물은 그대로 둡니다"
                  onClick={() => addReusable("converted")}
                >
                  변환한 원본 {reusable.converted.length}개 다시 변환
                </button>
              )}
              {reusable.oldOutputs.length > 0 && (
                <button
                  type="button"
                  className="ml-2 underline underline-offset-2 hover:text-amber-200"
                  title="이름만 비슷한 원본이면 넣으세요. 결과물을 다시 변환하면 화질이 떨어집니다"
                  onClick={() => addReusable("oldOutputs")}
                >
                  예전 결과물로 보이는 {reusable.oldOutputs.length}개도 변환
                </button>
              )}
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
            paused={paused}
            onTogglePaused={togglePaused}
            onRetry={retryJob}
            onOpenLog={openLog}
            onCancel={cancelJob}
            onDelete={deleteJob}
            onShowMetadata={showMetadata}
            onCompare={openDiff}
            onReveal={revealJob}
            onReorder={reorder}
            onClearFinished={clearFinished}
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
