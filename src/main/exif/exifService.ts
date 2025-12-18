import { spawn } from "node:child_process";
import { once } from "node:events";

export class ExifService {
  private readonly exiftoolPath: string;

  constructor(exiftoolPath = "exiftool") {
    this.exiftoolPath = exiftoolPath;
  }

  async cloneAndVerify(
    inputPath: string,
    outputPath: string,
    options?: { copyMetadata?: boolean; copyTimestamps?: boolean }
  ) {
    if (options?.copyMetadata !== false) {
      await this.copyAllMetadata(inputPath, outputPath);
    }
    if (options?.copyTimestamps !== false) {
      await this.copyTimestampsFromCreateDate(inputPath, outputPath);
    }
    await this.verify(inputPath, outputPath);
  }

  async copyAllMetadata(inputPath: string, outputPath: string) {
    const args = ["-overwrite_original", "-TagsFromFile", inputPath, "-All:All", outputPath];
    await this.run(args, "metadata copy failed", { inputPath, outputPath, step: "meta-copy" });
  }

  async copyTimestampsFromCreateDate(inputPath: string, outputPath: string) {
    const args = [
      "-overwrite_original",
      "-TagsFromFile",
      inputPath,
      "-FileModifyDate<CreateDate",
      "-FileCreateDate<CreateDate",
      outputPath
    ];
    await this.run(args, "timestamp copy failed", {
      inputPath,
      outputPath,
      step: "timestamp-copy"
    });
  }

  async verify(_inputPath: string, _outputPath: string) {
    // Placeholder for later: run exiftool in JSON mode on both files and diff tags of interest.
    return;
  }

  private async run(
    args: string[],
    errorMessage: string,
    context?: Record<string, string>
  ) {
    const stderrBuffer: string[] = [];
    console.log("[exiftool] start", this.exiftoolPath, args.join(" "));
    const child = spawn(this.exiftoolPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk) => {
      stderrBuffer.push(chunk.toString());
    });
    child.on("error", (err) => {
      console.error("[exiftool] spawn error", err);
    });
    const [code] = (await once(child, "close")) as [number | null];
    if (code !== 0) {
      const tail = stderrBuffer.slice(-5).join("").trim();
      throw new Error(`${errorMessage}. stderr tail: ${tail}. ctx: ${JSON.stringify(context)}`);
    }
  }

  async readSummary(filePath: string): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.exiftoolPath, ["-json", filePath], { stdio: ["ignore", "pipe", "pipe"] });
      const chunks: string[] = [];
      child.stdout?.on("data", (chunk) => chunks.push(chunk.toString()));
      const errors: string[] = [];
      child.stderr?.on("data", (chunk) => errors.push(chunk.toString()));
      child.on("error", (err) => reject(err));
      child.on("close", (code) => {
        if (code !== 0) {
          reject(new Error(`exiftool exited with code ${code}: ${errors.join("")}`));
          return;
        }
        try {
          const parsed = JSON.parse(chunks.join(""));
          resolve(Array.isArray(parsed) ? parsed[0] : parsed);
        } catch (error) {
          reject(error);
        }
      });
    });
  }
}
