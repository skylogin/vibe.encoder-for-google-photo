import type { ProgressSnapshot } from "../../common/types.js";

/**
 * 데이터 조각(chunk)을 완성된 줄 단위로 나눈다.
 * 조각 끝의 덜 끝난 줄은 다음 조각과 합친다.
 */
export class LineSplitter {
  private rest = "";

  push(chunk: string): string[] {
    const text = this.rest + chunk;
    const lines = text.split(/\r?\n|\r/);
    this.rest = lines.pop() ?? "";
    return lines;
  }

  /** 남은 줄을 돌려주고 비운다. 프로세스가 끝날 때 부른다. */
  flush(): string[] {
    const last = this.rest;
    this.rest = "";
    return last ? [last] : [];
  }
}

/**
 * 크기가 정해진 줄 버퍼. 오래된 줄부터 버린다.
 */
export class RingBuffer<T> {
  private readonly items: T[] = [];

  constructor(private readonly capacity: number) {}

  push(item: T) {
    this.items.push(item);
    if (this.items.length > this.capacity) this.items.splice(0, this.items.length - this.capacity);
  }

  toArray(): T[] {
    return [...this.items];
  }
}

const parseClock = (value: string | undefined): number | undefined => {
  if (!value) return undefined;
  const m = /^(-?\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(value.trim());
  if (!m) return undefined;
  const ms = (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000;
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : undefined;
};

const parseMicros = (value: string | undefined): number | undefined => {
  if (!value || !/^\d+$/.test(value.trim())) return undefined;
  return Math.round(Number(value) / 1000);
};

const parseNumber = (value: string | undefined): number | undefined => {
  if (value === undefined) return undefined;
  const n = Number(value.trim());
  return Number.isFinite(n) ? n : undefined;
};

const parseBitrate = (value: string | undefined): number | undefined => {
  const m = /^([\d.]+)\s*kbits\/s$/i.exec(value?.trim() ?? "");
  return m ? Number(m[1]) : undefined;
};

const parseSpeed = (value: string | undefined): number | undefined => {
  const m = /^([\d.]+)x$/i.exec(value?.trim() ?? "");
  if (!m) return undefined;
  const n = Number(m[1]);
  return n > 0 ? n : undefined;
};

export interface SnapshotInput {
  fields: Record<string, string>;
  durationMs?: number;
  elapsedMs?: number;
}

/**
 * `-progress` 블록 하나(키=값 묶음)로 진행 상태를 만든다.
 * - 시간은 out_time_us(마이크로초)를 먼저 쓴다. ffmpeg의 out_time_ms도 실제로는 마이크로초다.
 * - ETA는 ffmpeg speed가 있으면 그것으로, 없으면 경과 시간으로 계산한다.
 */
export const buildSnapshot = ({ fields, durationMs, elapsedMs }: SnapshotInput): ProgressSnapshot | null => {
  const outTimeMs =
    parseMicros(fields["out_time_us"]) ??
    parseMicros(fields["out_time_ms"]) ??
    parseClock(fields["out_time"]);
  const ended = fields["progress"] === "end";
  if (outTimeMs === undefined && !ended) return null;
  const outMs = outTimeMs ?? durationMs ?? 0;

  const speed = parseSpeed(fields["speed"]);
  const hasDuration = durationMs !== undefined && durationMs > 0;
  const percent = ended ? 100 : hasDuration ? Math.min(100, Math.max(0, (outMs / durationMs) * 100)) : 0;

  let etaMs: number | undefined;
  if (ended) {
    etaMs = 0;
  } else if (hasDuration) {
    const remaining = Math.max(0, durationMs - outMs);
    const realtime = speed ?? (elapsedMs && elapsedMs > 0 && outMs > 0 ? outMs / elapsedMs : undefined);
    etaMs = realtime ? remaining / realtime : undefined;
  }

  return {
    percent,
    outTimeMs: outMs,
    fps: parseNumber(fields["fps"]),
    bitrateKbps: parseBitrate(fields["bitrate"]),
    sizeBytes: parseNumber(fields["total_size"]),
    speed,
    etaMs
  };
};

/**
 * `ffmpeg -progress pipe:1` 출력을 읽는다.
 * ffmpeg는 키=값 줄을 여러 개 보낸 뒤 progress=continue|end 줄로 블록을 끝낸다.
 * 블록이 끝날 때만 진행 상태를 하나 만든다.
 */
export class ProgressParser {
  private readonly splitter = new LineSplitter();
  private fields: Record<string, string> = {};

  constructor(
    private readonly durationMs: number | undefined,
    private readonly now: () => number = Date.now,
    private readonly startedAt: number = now()
  ) {}

  push(chunk: string): ProgressSnapshot[] {
    return this.consume(this.splitter.push(chunk));
  }

  flush(): ProgressSnapshot[] {
    return this.consume(this.splitter.flush());
  }

  private consume(lines: string[]): ProgressSnapshot[] {
    const out: ProgressSnapshot[] = [];
    for (const line of lines) {
      const idx = line.indexOf("=");
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      this.fields[key] = value;
      if (key === "progress") {
        const snapshot = buildSnapshot({
          fields: this.fields,
          durationMs: this.durationMs,
          elapsedMs: this.now() - this.startedAt
        });
        if (snapshot) out.push(snapshot);
        this.fields = {};
      }
    }
    return out;
  }
}
