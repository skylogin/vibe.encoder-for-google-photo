import { spawn } from "node:child_process";
import { buildExifCopyArgs, LARGE_FILE_ARGS } from "./exifArgs.js";
import { withSafeSourcePath } from "./safeSourcePath.js";
import { KILL_GRACE_MS } from "../ffmpeg/ffmpegRunner.js";
import { findLostMetadata } from "../../common/metadataDiff.js";

interface ExifResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export class ExifService {
  constructor(
    private readonly exiftoolPath = "exiftool",
    /** 취소한 뒤 exiftool이 스스로 끝나기를 기다리는 시간(ms). */
    private readonly killGraceMs = KILL_GRACE_MS
  ) {}

  /** exiftool을 실행할 수 있는지 본다. 없으면 이해하기 쉬운 오류를 던진다. */
  async assertAvailable(): Promise<void> {
    const reason = await this.exec(["-ver"]).then(
      ({ code, stderr }) => (code === 0 ? null : stderr.trim() || `종료 코드 ${code}`),
      (error: unknown) => (error instanceof Error ? error.message : String(error))
    );
    if (reason) {
      throw new Error(
        `exiftool을 실행할 수 없습니다(${this.exiftoolPath}). 설치와 설정의 경로를 확인하세요: ${reason}`
      );
    }
  }

  /**
   * 메타 복사와 파일 시각 복사를 exiftool 한 번으로 실행한다.
   * exiftool은 메타를 쓸 때 파일 전체를 다시 쓰므로 실행 횟수를 줄인다.
   * signal이 취소되면 exiftool을 끝내고 오류를 던진다.
   */
  async copyMetadata(
    inputPath: string,
    outputPath: string,
    options?: { copyMetadata?: boolean; copyTimestamps?: boolean },
    signal?: AbortSignal
  ) {
    await withSafeSourcePath(inputPath, async (sourcePath) => {
      const args = buildExifCopyArgs(sourcePath, outputPath, {
        copyMetadata: options?.copyMetadata !== false,
        copyTimestamps: options?.copyTimestamps !== false
      });
      if (!args) return;
      console.log("[exiftool] start", this.exiftoolPath, args.join(" "));
      const { code, stderr } = await this.exec(args, signal);
      if (code !== 0) {
        throw new Error(
          `metadata copy failed. stderr tail: ${stderr.trim().slice(-1000)}. ctx: ${JSON.stringify({ inputPath, outputPath })}`
        );
      }
    });
  }

  /**
   * 원본에 있던 주요 메타(촬영일·기기·GPS)가 결과물에도 있는지 본다.
   * 빠지거나 달라진 키 이름을 돌려준다. 빈 배열이면 문제가 없다.
   */
  async verify(inputPath: string, outputPath: string, signal?: AbortSignal): Promise<string[]> {
    const [source, encoded] = await this.readSummaries([inputPath, outputPath], signal);
    return findLostMetadata(source ?? {}, encoded ?? {});
  }

  async readSummary(filePath: string): Promise<Record<string, unknown>> {
    const [summary] = await this.readSummaries([filePath]);
    return summary ?? {};
  }

  /**
   * 여러 파일의 메타를 exiftool 한 번으로 읽는다.
   * 결과는 입력 순서대로 돌려준다. 읽지 못한 파일은 빈 객체다.
   */
  async readSummaries(
    filePaths: string[],
    signal?: AbortSignal
  ): Promise<Record<string, unknown>[]> {
    const parsed = await this.readJson(filePaths, signal);
    // exiftool은 Windows 경로의 \를 /로 바꿔 SourceFile에 적는다.
    const norm = (p: unknown) => String(p).replace(/\\/g, "/");
    const bySource = new Map(parsed.map((entry) => [norm(entry.SourceFile), entry]));
    return filePaths.map((p) => bySource.get(norm(p)) ?? {});
  }

  private async readJson(
    filePaths: string[],
    signal?: AbortSignal
  ): Promise<Array<Record<string, unknown>>> {
    const { code, stdout, stderr } = await this.exec([...LARGE_FILE_ARGS, "-json", ...filePaths], signal);
    // exiftool은 파일 일부를 읽지 못하면 1을 돌려주지만 나머지 결과는 출력한다.
    if (code !== 0 && !stdout.trim()) {
      throw new Error(`exiftool exited with code ${code}: ${stderr}`);
    }
    const parsed: unknown = JSON.parse(stdout);
    return (Array.isArray(parsed) ? parsed : [parsed]) as Array<Record<string, unknown>>;
  }

  /**
   * exiftool을 실행하고 끝날 때까지 기다린다.
   * 취소하면 SIGINT를 보낸다. exiftool은 SIGINT를 받으면 쓰던 임시 파일을 지우고 끝난다.
   * SIGTERM으로 끝내면 결과물만 한 임시 파일이 남는다.
   * 프로세스가 정말 끝난 뒤에 오류를 던진다. 그래야 그다음 파일 정리와 겹치지 않는다.
   */
  private exec(args: string[], signal?: AbortSignal): Promise<ExifResult> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error("exiftool canceled"));
        return;
      }
      const child = spawn(this.exiftoolPath, args, { stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));

      let killTimer: ReturnType<typeof setTimeout> | undefined;
      const onAbort = () => {
        child.kill("SIGINT");
        killTimer = setTimeout(() => child.kill("SIGKILL"), this.killGraceMs);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      const cleanup = () => {
        clearTimeout(killTimer);
        signal?.removeEventListener("abort", onAbort);
      };

      child.on("error", (error) => {
        cleanup();
        reject(error);
      });
      child.on("close", (code) => {
        cleanup();
        if (signal?.aborted) reject(new Error("exiftool canceled"));
        else resolve({ code, stdout, stderr });
      });
    });
  }
}
