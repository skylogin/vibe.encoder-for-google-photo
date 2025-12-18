import fs from "node:fs";
import path from "node:path";
import { ToolPaths } from "../../common/types.js";

interface AppConfig {
  concurrency: number;
  ffmpeg: ToolPaths;
  presets: Array<{
    name: string;
    crf: number;
    preset: string;
    extraX265Params?: string;
  }>;
  outputTemplate: string;
}

const defaultConfig: AppConfig = {
  concurrency: 1,
  ffmpeg: {
    ffmpeg: "ffmpeg",
    ffprobe: "ffprobe",
    exiftool: "exiftool"
  },
  presets: [
    { name: "Default Veryslow", crf: 24, preset: "veryslow", extraX265Params: "" }
  ],
  outputTemplate: "{orig}_crf{crf}.{ext}"
};

export class ConfigManager {
  private readonly configPath: string;
  private cache: AppConfig;

  constructor() {
    const baseDir =
      process.env.ENCODER_CONFIG_DIR ??
      path.join(process.cwd(), ".encoder-for-google-photo");
    fs.mkdirSync(baseDir, { recursive: true });
    this.configPath = path.join(baseDir, "config.json");
    this.cache = this.load();
  }

  getConfig(): AppConfig {
    return this.cache;
  }

  updateConfig(next: Partial<AppConfig>) {
    this.cache = { ...this.cache, ...next };
    fs.writeFileSync(this.configPath, JSON.stringify(this.cache, null, 2), "utf8");
  }

  private load(): AppConfig {
    if (!fs.existsSync(this.configPath)) {
      fs.writeFileSync(this.configPath, JSON.stringify(defaultConfig, null, 2), "utf8");
      return defaultConfig;
    }
    try {
      const raw = fs.readFileSync(this.configPath, "utf8");
      return { ...defaultConfig, ...JSON.parse(raw) };
    } catch (error) {
      console.error("Failed to load config, falling back to defaults", error);
      return defaultConfig;
    }
  }
}
