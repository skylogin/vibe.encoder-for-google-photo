import type { ProgressSnapshot } from "../../common/types.js";

// Parses single-line ffmpeg stderr progress (when using -progress pipe:1, but also works with log lines that expose key=val)
export const parseProgressLine = (line: string, durationMs?: number): ProgressSnapshot | null => {
  const clean = line.trim();
  if (!clean.includes("=")) return null;

  const parts = Object.fromEntries(
    clean
      .split(/\s+/)
      .map((kv) => kv.split("=", 2))
      .filter(([k, v]) => k && v)
  );

  const outTimeMs =
    parseTimeToMs(parts["out_time"] ?? parts["out_time_ms"]) ?? parseTimeToMs(parts["time"]);
  if (outTimeMs === null) return null;

  const sizeBytes = parts["total_size"] ? Number(parts["total_size"]) : undefined;
  const bitrateKbps = parts["bitrate"] ? parseBitrate(parts["bitrate"]) : undefined;
  const fps = parts["fps"] ? Number(parts["fps"]) : undefined;
  const speed = parts["speed"] ? parseSpeed(parts["speed"]) : undefined;
  const percent =
    parts["progress"] === "end"
      ? 100
      : durationMs
        ? Math.min(100, Math.max(0, (outTimeMs / durationMs) * 100))
        : undefined;
  const etaMs =
    durationMs && speed && speed > 0
      ? Math.max(0, (durationMs - outTimeMs) / speed)
      : durationMs
        ? Math.max(0, durationMs - outTimeMs)
        : undefined;

  return {
    percent: percent ?? 0,
    outTimeMs,
    fps,
    bitrateKbps,
    sizeBytes,
    etaMs,
    speed
  };
};

const parseTimeToMs = (value?: string): number | null => {
  if (!value) return null;
  if (value.endsWith("ms")) {
    return Number(value.replace("ms", ""));
  }
  const parts = value.split(":").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [h, m, s] = parts;
  return Math.round((h * 3600 + m * 60 + s) * 1000);
};

const parseBitrate = (value: string): number | undefined => {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.endsWith("kbits/s")) {
    return Number(trimmed.replace("kbits/s", ""));
  }
  if (trimmed.endsWith("kb/s")) {
    return Number(trimmed.replace("kb/s", ""));
  }
  return undefined;
};

const parseSpeed = (value: string): number | undefined => {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.endsWith("x")) {
    const num = Number(trimmed.replace("x", ""));
    return Number.isNaN(num) ? undefined : num;
  }
  return undefined;
};
