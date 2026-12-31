import { useCallback, useEffect, useRef, useState } from "react";
import type { ToolName } from "../../common/types.js";
import type { UiJob, UiOptions } from "./types.js";
import { DEFAULT_ENCODE_OPTIONS } from "../../common/defaults.js";
import { mergeWithMainJobs } from "./jobList.js";

export const useIpcStatus = (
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
export const useRestoreJobs = (setJobs: (update: (prev: UiJob[]) => UiJob[]) => void) => {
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

/** 앱을 열 때 찾지 못한 도구. 화면에 설치 방법을 보일 때 쓴다. */
export const useMissingTools = () => {
  const [missing, setMissing] = useState<ToolName[]>([]);
  useEffect(() => {
    let active = true;
    window.encoderApi
      ?.getMissingTools()
      .then((tools) => {
        if (active) setMissing(tools);
      })
      .catch((error: unknown) => console.warn("[tools] check failed", error));
    return () => {
      active = false;
    };
  }, []);
  return missing;
};

/** 일시정지 상태. main의 값을 따른다. 바꿀 때도 main에 요청하고 알림을 기다린다. */
export const usePaused = () => {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const api = window.encoderApi;
    if (!api) return;
    let active = true;
    const off = api.onPaused(setPaused);
    api
      .isPaused()
      .then((value) => {
        if (active) setPaused(value);
      })
      .catch((error: unknown) => console.warn("[queue] pause state failed", error));
    return () => {
      active = false;
      off();
    };
  }, []);
  const toggle = useCallback(() => {
    const api = window.encoderApi;
    void (paused ? api?.startQueue() : api?.pauseQueue());
  }, [paused]);
  return [paused, toggle] as const;
};

/**
 * 드롭 영역 밖에 파일을 놓아도 창이 그 파일로 넘어가지 않게 한다.
 * 드롭 영역은 자기 이벤트를 따로 처리한다.
 */
export const usePreventWindowDrop = () => {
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
export const useSavedOptions = () => {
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
