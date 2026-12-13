import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { PowerGuard } from "./powerGuard.js";

const fakeChild = () => {
  const child = new EventEmitter() as ChildProcess;
  child.kill = vi.fn(() => true);
  return child;
};

const setup = (platform: NodeJS.Platform) => {
  const blocker = { start: vi.fn(() => 7), stop: vi.fn() };
  const child = fakeChild();
  const spawnCaffeinate = vi.fn(() => child);
  const guard = new PowerGuard({ blocker, platform, spawnCaffeinate });
  return { guard, blocker, child, spawnCaffeinate };
};

describe("PowerGuard", () => {
  it("작업 중에만 잠자기를 막는다", () => {
    const { guard, blocker } = setup("darwin");
    expect(guard.active).toBe(false);
    guard.acquire(false);
    guard.acquire(false);
    expect(blocker.start).toHaveBeenCalledTimes(1);
    guard.release();
    expect(blocker.stop).toHaveBeenCalledWith(7);
    expect(guard.active).toBe(false);
  });

  it("macOS에서 옵션이 켜지면 caffeinate를 한 번만 띄우고 끝낸다", () => {
    const { guard, child, spawnCaffeinate } = setup("darwin");
    guard.acquire(true);
    guard.acquire(true);
    expect(spawnCaffeinate).toHaveBeenCalledTimes(1);
    guard.release();
    expect(child.kill).toHaveBeenCalled();
  });

  it("Windows에서는 caffeinate를 띄우지 않는다", () => {
    const { guard, spawnCaffeinate } = setup("win32");
    guard.acquire(true);
    expect(spawnCaffeinate).not.toHaveBeenCalled();
  });
});
