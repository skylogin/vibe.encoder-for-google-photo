/**
 * 만든 앱을 Finder에서 연 것처럼 띄우고, 영상 하나를 실제로 인코딩해 본다. macOS에서만 쓴다.
 * 사용: node scripts/smoke-mac.mjs <영상 경로> <화면 저장 폴더>
 *
 * - open으로 열면 터미널의 PATH를 받지 못한다. 그래서 Homebrew 도구를 찾는지 볼 수 있다.
 * - 화면은 Chrome DevTools Protocol로 확인한다. 앱 코드에는 시험용 기능을 넣지 않는다.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PORT = 9333;
const [video, shotDir] = process.argv.slice(2);
if (!video || !shotDir) throw new Error("사용: node scripts/smoke-mac.mjs <영상 경로> <화면 저장 폴더>");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (what, check, timeoutMs = 60_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check().catch(() => undefined);
    if (value) return value;
    await sleep(500);
  }
  throw new Error(`시간 안에 끝나지 않음: ${what}`);
};

const release = path.resolve("release");
const appPath = fs
  .readdirSync(release)
  .filter((name) => fs.statSync(path.join(release, name)).isDirectory())
  .flatMap((dir) => fs.readdirSync(path.join(release, dir)).map((name) => path.join(release, dir, name)))
  .find((name) => name.endsWith(".app"));
if (!appPath) throw new Error("release 폴더에 앱이 없습니다. 먼저 yarn dist:mac을 실행하세요.");

execFileSync("codesign", ["--verify", "--deep", "--strict", appPath], { stdio: "inherit" });
execFileSync("open", ["-n", appPath, "--args", `--remote-debugging-port=${PORT}`]);

const page = await until("앱 화면", async () => {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  return targets.find((t) => t.type === "page" && t.url.includes("index.html"));
});
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});
let lastId = 0;
const waiting = new Map();
socket.addEventListener("message", ({ data }) => {
  const message = JSON.parse(data);
  waiting.get(message.id)?.(message);
  waiting.delete(message.id);
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++lastId;
    waiting.set(id, ({ result, error }) => (error ? reject(new Error(error.message)) : resolve(result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};
fs.mkdirSync(shotDir, { recursive: true });
const shot = async (name) => {
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(shotDir, `${name}.png`), Buffer.from(data, "base64"));
};
const screenText = () => evaluate("document.body.innerText");
const press = (label) =>
  evaluate(`[...document.querySelectorAll("button")].find((b) => b.innerText.includes(${JSON.stringify(label)})).click()`);
const screenHas = (text) => evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`);

/** 가장 작은 창에서도 목록이 화면 밖으로 넘치지 않는지 본다. */
const checkLayout = async () => {
  await send("Emulation.setDeviceMetricsOverride", { width: 860, height: 600, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  const { list, height, scrollWidth } = await evaluate(`(() => {
    const { top, bottom } = [...document.querySelectorAll("section")].at(-1).getBoundingClientRect();
    return { list: { top, bottom }, height: innerHeight, scrollWidth: document.documentElement.scrollWidth };
  })()`);
  console.log("작은 창", JSON.stringify({ list, height, scrollWidth }));
  if (list.bottom > height || list.bottom - list.top < 180) throw new Error("작은 창에서 목록이 잘립니다");
  if (scrollWidth > 860) throw new Error("작은 창에서 화면이 옆으로 넘칩니다");
  await send("Emulation.clearDeviceMetricsOverride");
};

try {
  await until("목록 화면", () => screenHas("대기 큐"));
  const missing = await evaluate("window.encoderApi.getMissingTools()");
  if (missing.length) throw new Error(`도구를 찾지 못함: ${missing.join(", ")}`);
  await checkLayout();
  await shot("1-start");

  await press("옵션");
  await until("옵션 화면", () => screenHas("최소 절약 비율"));
  await shot("2-options");
  await press("닫기");

  await press("일시정지");
  await until("일시정지 안내", () => screenHas("일시정지했습니다"));
  const request = {
    id: "smoke-1",
    inputPath: path.resolve(video),
    // CRF가 24보다 낮으면 비트레이트가 높아도 시험 인코딩을 거친다.
    encodeOptions: { crf: 23, preset: "medium", threads: 0, nice: 0 }
  };
  await evaluate(`window.encoderApi.addJob(${JSON.stringify(request)})`);
  // 화면을 새로 열면 main의 목록과 일시정지 상태를 받아 온다.
  await send("Page.reload");
  await until("멈춘 대기 목록", async () => (await screenHas("일시정지했습니다")) && (await screenHas(path.basename(video))));
  await checkLayout();
  await shot("3-paused");
  await press("다시 시작");
  const job = await until(
    "인코딩",
    async () => {
      const [found] = await evaluate("window.encoderApi.listJobs()");
      return ["done", "failed", "canceled"].includes(found?.state) ? found : undefined;
    },
    180_000
  );
  console.log(JSON.stringify(job, null, 2));
  await until("끝난 작업 화면", () => screenHas(job.state === "failed" ? "실패" : "완료"));
  await shot("4-finished");
  console.log(`--- 화면 ---\n${await screenText()}\n------------`);
  if (job.result?.kind !== "encoded") throw new Error(`인코딩되지 않음: ${job.error ?? job.result?.reason}`);
  if (job.plan?.predictedBytes === undefined) throw new Error("시험 인코딩을 거치지 않았습니다");
  if (!(await screenHas("에서 총"))) throw new Error("줄어든 용량이 화면에 없습니다");
  await press("끝난 항목 지우기");
  await until("지운 목록", () => screenHas("대기 중인 파일이 없습니다"));
  if ((await evaluate("window.encoderApi.listJobs()")).length) throw new Error("지운 작업이 main에 남았습니다");
  if (!fs.existsSync(job.outputPath)) throw new Error("목록에서 지웠는데 결과물이 없어졌습니다");
  console.log("확인 끝");
} finally {
  // 앱이 꺼지면 답이 오지 않는다. 연결이 끊길 때까지만 기다린다.
  const closed = new Promise((resolve) => socket.addEventListener("close", resolve, { once: true }));
  send("Browser.close").catch(() => {});
  await Promise.race([closed, sleep(5000)]);
  socket.close();
}
