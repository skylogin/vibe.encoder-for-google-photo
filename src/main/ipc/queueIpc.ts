import type { IpcMain } from "electron";
import { IpcChannel } from "../../common/ipc.js";
import type { JobQueue } from "../queue/jobQueue.js";
import type { ToolName } from "../../common/types.js";
import type { ConfigManager } from "../config/configManager.js";
import { classifyInput, SKIP_REASON_LABEL } from "../../common/inputFilter.js";
import { resolveInputs } from "../queue/inputResolver.js";
import { pathKey } from "../queue/outputPaths.js";
import { sanitizePostfix } from "../../common/outputPath.js";
import {
  parseAbsolutePath,
  parseAbsolutePathArray,
  parseAddJobRequest,
  parseString,
  parseStringArray
} from "./validate.js";

/**
 * renderer 요청을 받는다. 모든 입력값은 검사한 뒤에 큐로 넘긴다.
 * 출력 경로는 renderer에서 받지 않는다. 큐가 정한다.
 */
export const registerQueueIpc = (
  ipcMain: IpcMain,
  queue: JobQueue,
  config: ConfigManager,
  missingTools: ToolName[],
  /** Finder에서 파일을 보인다. */
  showInFolder: (filePath: string) => void
) => {
  ipcMain.handle(IpcChannel.add, (_event, raw: unknown) => {
    const request = parseAddJobRequest(raw);
    // 화면이 거르지 못한 입력도 여기서 한 번 더 막는다. 거부 이유는 화면에 실패로 보인다.
    const reason = classifyInput(request.inputPath, sanitizePostfix(request.encodeOptions.outputPostfix));
    if (reason) throw new Error(`큐에 넣지 않았습니다: ${SKIP_REASON_LABEL[reason]}`);
    queue.enqueue(request);
  });

  ipcMain.handle(IpcChannel.pause, () => queue.pause());
  ipcMain.handle(IpcChannel.resume, () => queue.resume());
  ipcMain.handle(IpcChannel.isPaused, () => queue.isPaused());
  ipcMain.handle(IpcChannel.retry, (_event, raw: unknown) =>
    queue.retry(parseString(raw, "작업 id", 64))
  );
  ipcMain.handle(IpcChannel.setConcurrency, (_event, raw: unknown) => {
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 8) {
      throw new Error("동시 작업 수가 잘못되었습니다.");
    }
    queue.setMaxConcurrency(raw);
  });
  ipcMain.handle(IpcChannel.cancel, (_event, raw: unknown) =>
    queue.cancel(parseString(raw, "작업 id", 64))
  );
  ipcMain.handle(IpcChannel.delete, (_event, raw: unknown) =>
    queue.deleteJob(parseString(raw, "작업 id", 64))
  );
  ipcMain.handle(IpcChannel.getLog, (_event, raw: unknown) =>
    queue.readJobLog(parseString(raw, "작업 id", 64))
  );
  ipcMain.handle(IpcChannel.getMetadata, (_event, raw: unknown) =>
    queue.readMetadata(parseAbsolutePath(raw, "파일 경로"))
  );
  ipcMain.handle(IpcChannel.compareMetadata, (_event, rawSource: unknown, rawEncoded: unknown) =>
    queue.compareMetadata(
      parseAbsolutePath(rawSource, "원본 경로"),
      parseAbsolutePath(rawEncoded, "결과물 경로")
    )
  );
  ipcMain.handle(IpcChannel.reorder, (_event, raw: unknown) =>
    queue.reorderQueued(parseStringArray(raw, "작업 id"))
  );
  ipcMain.handle(IpcChannel.startJob, (_event, raw: unknown) =>
    queue.startJob(parseString(raw, "작업 id", 64))
  );
  ipcMain.handle(IpcChannel.list, () => queue.listJobs());
  ipcMain.handle(IpcChannel.resolveInputs, (_event, rawPaths: unknown, rawPostfix: unknown) => {
    const paths = parseAbsolutePathArray(rawPaths, "입력 파일");
    const postfix = typeof rawPostfix === "string" ? sanitizePostfix(rawPostfix) : "";
    const pending = queue.pendingInputs();
    return resolveInputs(paths, {
      postfix,
      usedPostfixes: config.getUsedPostfixes(),
      isQueued: (filePath) => pending.has(pathKey(filePath))
    });
  });
  // 경로는 화면에서 받지 않는다. 목록에 있는 작업의 파일만 보인다.
  ipcMain.handle(IpcChannel.reveal, (_event, raw: unknown) => {
    const filePath = queue.fileToReveal(parseString(raw, "작업 id", 64));
    if (filePath) showInFolder(filePath);
    return filePath !== null;
  });
  ipcMain.handle(IpcChannel.getMissingTools, () => missingTools);
  ipcMain.handle(IpcChannel.getEncodeOptions, () => config.getEncodeOptions());
  ipcMain.handle(IpcChannel.setEncodeOptions, (_event, raw: unknown) =>
    config.setEncodeOptions(raw)
  );
};
