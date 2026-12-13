import { app, BrowserWindow as ElectronBrowserWindow, ipcMain, powerSaveBlocker } from "electron";
import type { BrowserWindow } from "electron";
import path from "node:path";
import fs from "node:fs";
import { JobQueue } from "./queue/jobQueue.js";
import { registerQueueIpc } from "./ipc/queueIpc.js";
import { ConfigManager } from "./config/configManager.js";

let mainWindow: BrowserWindow | null = null;
let psBlockerId: number | null = null;

const queue = new JobQueue();
// TODO(13번): 설정을 큐와 renderer에 연결한다. 지금은 설정 파일만 만든다.
const _configManager = new ConfigManager();

// __dirname is available in CommonJS output
const appRoot = process.cwd();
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
  mainWindow = new ElectronBrowserWindow({
    width: 1200,
    height: 1000,
    minHeight: 860,
    backgroundColor: "#0f172a",
    webPreferences: {
      // Preload is compiled to JS in dist/main/main
      preload: path.join(__dirname, "preload.js")
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  try {
    if (devServerUrl) {
      await mainWindow.loadURL(devServerUrl);
    } else {
      await waitForRenderer(rendererDist);
      await mainWindow.loadFile(rendererDist);
    }
  } catch (error) {
    console.error("Failed to load renderer, falling back to source html", error);
    await mainWindow.loadFile(rendererFallback);
  }
};

const ensureWakeLock = () => {
  if (psBlockerId !== null) return;
  psBlockerId = powerSaveBlocker.start("prevent-app-suspension");
};

const releaseWakeLock = () => {
  if (psBlockerId === null) return;
  powerSaveBlocker.stop(psBlockerId);
  psBlockerId = null;
};

app.whenReady().then(async () => {
  await createWindow();
  registerQueueIpc(ipcMain, queue);
  ensureWakeLock();
  queue.on("progress", (job, progress) => {
    mainWindow?.webContents.send("job:progress", { id: job.id, progress });
  });
  queue.on("status", (job) => {
    // 로그는 job:log로 따로 보낸다. 상태 이벤트에는 넣지 않는다.
    const { logs: _logs, ...statusPayload } = job;
    mainWindow?.webContents.send("job:status", statusPayload);
  });
  queue.on("log", (job, message) => {
    mainWindow?.webContents.send("job:log", { id: job.id, message });
  });

  app.on("activate", () => {
    if (ElectronBrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  releaseWakeLock();
  if (process.platform !== "darwin") {
    app.quit();
  }
});
