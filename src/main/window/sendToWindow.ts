import type { IpcChannel } from "../../common/ipc.js";

type EventChannel = (typeof IpcChannel)[keyof typeof IpcChannel];

/** BrowserWindow 중 쓰는 부분. 테스트에서 바꿔 끼운다. */
export interface SendTarget {
  isDestroyed: () => boolean;
  readonly webContents: {
    isDestroyed: () => boolean;
    send: (channel: string, payload: unknown) => void;
  };
}

/**
 * 창이 살아 있을 때만 이벤트를 보낸다.
 * macOS는 창을 닫아도 앱과 인코딩이 계속 돈다. 닫힌 창에 보내면 Electron이 오류를 던진다.
 */
export const sendToWindow = (window: SendTarget | null, channel: EventChannel, payload: unknown) => {
  if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return;
  window.webContents.send(channel, payload);
};
