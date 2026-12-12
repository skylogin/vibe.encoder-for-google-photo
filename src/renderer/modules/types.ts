import type { Job, VideoEncoder } from "../../common/types.js";

export type UiJob = Job & { displayName: string };

export interface UiOptions {
  crf: number;
  preset: string;
  threads: number;
  nice: number;
  x265Params: string;
  tagHvc1: boolean;
  copyMetadata: boolean;
  copyTimestamps: boolean;
  outputPostfix: string;
  runCaffeinate: boolean;
  encoder?: VideoEncoder;
  vtQuality?: number;
}
