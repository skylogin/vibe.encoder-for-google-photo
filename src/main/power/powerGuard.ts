import { spawn, type ChildProcess } from "node:child_process";

/** Electron powerSaveBlocker 중 쓰는 부분. 테스트에서 바꿔 끼운다. */
export interface SleepBlocker {
  start: (type: "prevent-app-suspension") => number;
  stop: (id: number) => void;
}

export interface PowerGuardOptions {
  blocker: SleepBlocker;
  platform?: NodeJS.Platform;
  spawnCaffeinate?: () => ChildProcess;
}

/**
 * 인코딩하는 동안만 잠자기를 막는다.
 * - 작업이 시작되면 acquire, 모든 작업이 끝나면 release를 부른다.
 * - caffeinate는 macOS에서만, 옵션이 켜진 작업이 있을 때만 쓴다.
 */
export class PowerGuard {
  private readonly blocker: SleepBlocker;
  private readonly platform: NodeJS.Platform;
  private readonly spawnCaffeinate: () => ChildProcess;
  private blockerId: number | null = null;
  private caffeinate: ChildProcess | null = null;

  constructor(options: PowerGuardOptions) {
    this.blocker = options.blocker;
    this.platform = options.platform ?? process.platform;
    this.spawnCaffeinate =
      options.spawnCaffeinate ??
      // -w: 앱이 죽어도 caffeinate가 남지 않게 앱 프로세스를 따라 끝낸다.
      (() => spawn("caffeinate", ["-dims", "-w", String(process.pid)], { stdio: "ignore" }));
  }

  get active() {
    return this.blockerId !== null;
  }

  acquire(useCaffeinate: boolean) {
    if (this.blockerId === null) {
      try {
        this.blockerId = this.blocker.start("prevent-app-suspension");
      } catch (error) {
        console.warn("[power] powerSaveBlocker failed", error);
      }
    }
    if (useCaffeinate && this.platform === "darwin" && !this.caffeinate) {
      try {
        const child = this.spawnCaffeinate();
        child.on("error", (err) => {
          console.warn("[power] caffeinate error", err);
          if (this.caffeinate === child) this.caffeinate = null;
        });
        this.caffeinate = child;
      } catch (error) {
        console.warn("[power] caffeinate failed", error);
      }
    }
  }

  release() {
    if (this.blockerId !== null) {
      this.blocker.stop(this.blockerId);
      this.blockerId = null;
    }
    if (this.caffeinate) {
      this.caffeinate.kill("SIGTERM");
      this.caffeinate = null;
    }
  }
}
