import {
  app,
  BrowserWindow as ElectronBrowserWindow,
  dialog,
  ipcMain,
  Notification,
  powerSaveBlocker,
  shell
} from "electron";
import type { BrowserWindow } from "electron";
import path from "node:path";
import fs from "node:fs";
import { JobQueue } from "./queue/jobQueue.js";
import { QueueStore } from "./queue/queueStore.js";
import { registerQueueIpc } from "./ipc/queueIpc.js";
import { ConfigManager } from "./config/configManager.js";
import { findTools } from "./tools/toolFinder.js";
import { PowerGuard } from "./power/powerGuard.js";
import { BatchTracker, type BatchSummary } from "./notify/batchTracker.js";
import { sendToWindow } from "./window/sendToWindow.js";
import { IpcChannel, type JobStatusEvent } from "../common/ipc.js";

let mainWindow: BrowserWindow | null = null;
/** 앱 종료 처리를 시작했는지, 끝냈는지. */
let shutdownStarted = false;
let shutdownDone = false;

/**
 * 앱은 하나만 띄운다. 둘이 같은 작업 목록을 되살리면 같은 영상을 두 번 인코딩하고,
 * 서로의 임시 파일을 지울 수 있다.
 * exit은 before-quit을 거치지 않으므로 먼저 뜬 앱의 목록을 건드리지 않는다.
 */
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.exit(0);

/**
 * 설정과 로그는 사용자 데이터 폴더에 둔다.
 * 실행 위치(process.cwd())는 패키징하면 쓸 수 없는 곳일 수 있다.
 * ENCODER_CONFIG_DIR가 있으면 설정은 그 폴더를 쓴다.
 */
const userDataDir = app.getPath("userData");
const config = new ConfigManager(process.env.ENCODER_CONFIG_DIR ?? userDataDir);
const tools = findTools(config.getConfig().ffmpeg);
if (tools.missing.length) console.warn("[tools] 찾지 못한 도구", tools.missing);
const queue = new JobQueue({
  logsDir: path.join(userDataDir, "logs"),
  tools: tools.paths,
  // 잠자기 방지는 인코딩하는 동안만 켠다.
  power: new PowerGuard({ blocker: powerSaveBlocker }),
  store: new QueueStore(userDataDir)
});
queue.setMaxConcurrency(config.getConfig().concurrency);

// 개발 실행(electron .)과 패키징 모두 앱 폴더 기준으로 찾는다.
const appRoot = app.getAppPath();
const rendererDist = path.join(appRoot, "dist", "renderer", "index.html");
const rendererFallback = path.join(appRoot, "src", "renderer", "index.html");

const waitForRenderer = async (filePath: string, attempts = 30, intervalMs = 500) => {
  for (let i = 0; i < attempts; i++) {
    if (fs.existsSync(filePath)) return;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Renderer bundle not found at ${filePath}`);
};

const createWindow = async () => {
  const window = new ElectronBrowserWindow({
    width: 1200,
    height: 1000,
    // 13인치 노트북에서도 창 전체가 화면 안에 들어온다.
    minWidth: 860,
    minHeight: 600,
    backgroundColor: "#0f172a",
    webPreferences: {
      // Preload is compiled to JS in dist/main/main
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow = window;
  // 닫힌 창을 다시 쓰지 않게 비운다. macOS는 창을 닫아도 앱이 계속 돈다.
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });

  // 드롭 영역 밖에 파일을 놓거나 링크를 누르면 Electron은 창을 그 주소로 옮긴다.
  // 그러면 앱 화면이 사라진다. 이 앱은 다른 주소로 갈 일이 없으므로 모두 막는다.
  // 같은 화면을 다시 여는 것(새로고침)은 허용한다.
  const contents = window.webContents;
  contents.on("will-navigate", (event, url) => {
    if (url === contents.getURL()) return;
    console.warn("[window] navigation blocked", url);
    event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  try {
    if (devServerUrl) {
      await window.loadURL(devServerUrl);
    } else {
      await waitForRenderer(rendererDist);
      await window.loadFile(rendererDist);
    }
  } catch (error) {
    // 화면을 여는 중에 창을 닫았다. 다시 열 때 새 창을 만든다.
    if (window.isDestroyed()) return;
    console.error("Failed to load renderer, falling back to source html", error);
    await window.loadFile(rendererFallback);
  }
};

/** 창을 앞으로 가져온다. 닫혀 있으면 새로 연다. */
const showWindow = () => {
  if (!mainWindow) {
    void createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
};

const batch = new BatchTracker();
/** 사라지면 눌러도 창이 열리지 않으므로 마지막 알림을 붙잡아 둔다. */
let finishNotice: Notification | null = null;

/** 모두 끝났다고 알린다. 앱을 보고 있으면 알리지 않는다. */
const notifyFinished = ({ title, body }: BatchSummary) => {
  if (mainWindow?.isFocused()) return;
  // 알림을 꺼 두었거나 뜨지 않아도 알 수 있게 Dock 아이콘도 한 번 튄다.
  app.dock?.bounce("informational");
  if (!Notification.isSupported()) return;
  finishNotice = new Notification({ title, body });
  finishNotice.on("click", showWindow);
  finishNotice.show();
};

/** Dock 아이콘에 전체 진행률을 보인다. 진행 중인 영상이 없으면 지운다. */
const showDockProgress = () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setProgressBar(batch.progress(queue.listJobs()) ?? -1);
};

app.whenReady().then(async () => {
  if (!isFirstInstance) return;
  registerQueueIpc(ipcMain, queue, config, tools.missing, (filePath) => shell.showItemInFolder(filePath));
  queue.on("progress", (job, progress) => {
    sendToWindow(mainWindow, IpcChannel.progressEvent, { id: job.id, progress });
    showDockProgress();
  });
  queue.on("status", (job) => {
    // 로그는 job:log로 따로 보낸다. 상태 이벤트에는 넣지 않는다.
    const { logs: _logs, ...statusPayload } = job;
    const payload: JobStatusEvent = statusPayload;
    sendToWindow(mainWindow, IpcChannel.statusEvent, payload);
    const summary = batch.onStatus(job, queue.listJobs());
    showDockProgress();
    // 앱을 끄면서 멈춘 작업은 끝난 것이 아니다.
    if (summary && !shutdownStarted) notifyFinished(summary);
  });
  queue.on("log", (job, message) => {
    sendToWindow(mainWindow, IpcChannel.logEvent, { id: job.id, message });
  });
  // 결과물을 만든 postfix를 기억한다. 나중에 postfix를 바꿔도 그 결과물을 다시 변환하지 않는다.
  queue.on("status", (job) => {
    if (job.state === "done" && job.outputPath) config.rememberPostfix(job.encodeOptions?.outputPostfix);
  });
  queue.on("paused", (paused) => sendToWindow(mainWindow, IpcChannel.pausedEvent, paused));
  // 창보다 먼저 되살린다. 화면은 열리면서 이 목록을 받아 간다.
  queue.restore();
  await createWindow();

  // 앱을 한 번 더 열면 새로 띄우지 않고 이 창을 앞으로 가져온다.
  app.on("second-instance", showWindow);

  app.on("activate", () => {
    if (ElectronBrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

/**
 * 앱 종료 처리.
 * 1. 진행 중인 작업이 있으면 종료할지 묻는다.
 * 2. 종료하면 ffmpeg·exiftool을 멈추고 임시 파일을 지운 뒤 끝낸다.
 * 이렇게 하지 않으면 앱이 꺼진 뒤에도 ffmpeg가 계속 돌고 .encoding 파일이 남는다.
 */
app.on("before-quit", (event) => {
  if (shutdownDone) return;
  event.preventDefault();
  if (shutdownStarted) return;

  if (queue.hasActiveJobs()) {
    const options = {
      type: "warning" as const,
      buttons: ["종료", "취소"],
      defaultId: 1,
      cancelId: 1,
      message: "인코딩 중인 작업이 있습니다.",
      detail: "종료하면 진행 중인 작업을 멈춥니다. 다음에 앱을 열면 그 영상은 처음부터 다시 인코딩하고, 대기 중인 영상은 이어서 합니다. 원본과 완성된 결과물은 그대로 둡니다."
    };
    const choice = mainWindow
      ? dialog.showMessageBoxSync(mainWindow, options)
      : dialog.showMessageBoxSync(options);
    if (choice !== 0) return;
  }

  shutdownStarted = true;
  void queue
    .shutdown()
    .catch((error: unknown) => console.error("[app] shutdown failed", error))
    .finally(() => {
      shutdownDone = true;
      app.quit();
    });
});
