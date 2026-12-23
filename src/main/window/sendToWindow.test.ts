import { describe, expect, it } from "vitest";
import { sendToWindow, type SendTarget } from "./sendToWindow.js";

/** Electron 창처럼 닫힌 뒤 webContents를 읽으면 오류를 던진다. */
const makeWindow = () => {
  const sent: Array<[string, unknown]> = [];
  let destroyed = false;
  const window: SendTarget = {
    isDestroyed: () => destroyed,
    get webContents() {
      if (destroyed) throw new TypeError("Object has been destroyed");
      return {
        isDestroyed: () => destroyed,
        send: (channel: string, payload: unknown) => void sent.push([channel, payload])
      };
    }
  };
  return { window, sent, close: () => void (destroyed = true) };
};

describe("sendToWindow", () => {
  it("열린 창에 이벤트를 보낸다", () => {
    const { window, sent } = makeWindow();
    sendToWindow(window, "job:log", { id: "a" });
    expect(sent).toEqual([["job:log", { id: "a" }]]);
  });

  it("창이 닫혔거나 없으면 보내지 않고 오류도 던지지 않는다", () => {
    const { window, sent, close } = makeWindow();
    close();
    expect(() => sendToWindow(window, "job:log", {})).not.toThrow();
    expect(() => sendToWindow(null, "job:log", {})).not.toThrow();
    expect(sent).toEqual([]);
  });
});
