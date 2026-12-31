import fs from "node:fs";

/** MOV/MP4 파일의 상자(box) 하나. bodyStart와 end는 파일 안의 위치(byte)다. */
interface Box {
  type: string;
  bodyStart: number;
  end: number;
}

export interface DolbyVisionConfig {
  profile: number;
  /** 다른 기기가 보는 기본 화면의 형식. 0 없음, 1 HDR10, 2 SDR, 4 HLG, 6 Blu-ray HDR10 */
  compatibility: number;
}

export interface VideoSampleEntry {
  /** 영상 설명 안에 있는 상자 이름. 예: hvcC, mdcv, clli, amve */
  boxes: ReadonlySet<string>;
  dolbyVision?: DolbyVisionConfig;
}

/** 영상 설명 상자에서 하위 상자가 시작하기 전까지의 고정된 길이. */
const VISUAL_ENTRY_FIELDS = 78;
const DOLBY_BOXES = new Set(["dvcC", "dvvC", "dvwC"]);
/** 깨진 파일에서 끝없이 읽지 않게 한다. */
const MAX_BOXES = 10_000;

const readAt = async (file: fs.promises.FileHandle, position: number, length: number) => {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
};

/** start부터 end까지 이어진 상자를 차례로 돌려준다. 내용은 읽지 않고 건너뛴다. */
async function* boxesIn(
  file: fs.promises.FileHandle,
  start: number,
  end: number
): AsyncGenerator<Box> {
  let position = start;
  for (let n = 0; n < MAX_BOXES && position + 8 <= end; n++) {
    const header = await readAt(file, position, 16);
    if (header.length < 8) return;
    let size = header.readUInt32BE(0);
    let headerSize = 8;
    // 크기 1은 뒤의 8바이트에 진짜 크기가 있다는 뜻이고, 0은 끝까지라는 뜻이다.
    if (size === 1 && header.length === 16) {
      size = Number(header.readBigUInt64BE(8));
      headerSize = 16;
    } else if (size === 0) {
      size = end - position;
    }
    if (size < headerSize || position + size > end) return;
    yield {
      type: header.toString("latin1", 4, 8),
      bodyStart: position + headerSize,
      end: position + size
    };
    position += size;
  }
}

const findBox = async (file: fs.promises.FileHandle, parent: Box, path: string[]): Promise<Box | null> => {
  let current = parent;
  for (const type of path) {
    let next: Box | null = null;
    for await (const box of boxesIn(file, current.bodyStart, current.end)) {
      if (box.type !== type) continue;
      next = box;
      break;
    }
    if (!next) return null;
    current = next;
  }
  return current;
};

const isVideoTrack = async (file: fs.promises.FileHandle, trak: Box) => {
  const hdlr = await findBox(file, trak, ["mdia", "hdlr"]);
  // 버전(4), 예약(4) 다음에 트랙 종류가 있다.
  return !!hdlr && (await readAt(file, hdlr.bodyStart + 8, 4)).toString("latin1") === "vide";
};

const readDolbyVision = async (file: fs.promises.FileHandle, box: Box): Promise<DolbyVisionConfig | undefined> => {
  const body = await readAt(file, box.bodyStart, 5);
  if (body.length < 5) return undefined;
  return { profile: body.readUInt8(2) >> 1, compatibility: body.readUInt8(4) >> 4 };
};

/**
 * 첫 영상 트랙의 설명(stsd)에 있는 상자를 읽는다. MOV/MP4가 아니면 null이다.
 * 오래된 ffprobe는 주변 밝기 정보(amve)를 보여 주지 않아서 파일에서 직접 읽는다.
 */
export const readVideoSampleEntry = async (filePath: string): Promise<VideoSampleEntry | null> => {
  const file = await fs.promises.open(filePath, "r");
  try {
    const { size } = await file.stat();
    const moov = await findBox(file, { type: "", bodyStart: 0, end: size }, ["moov"]);
    if (!moov) return null;
    for await (const trak of boxesIn(file, moov.bodyStart, moov.end)) {
      if (trak.type !== "trak" || !(await isVideoTrack(file, trak))) continue;
      const stsd = await findBox(file, trak, ["mdia", "minf", "stbl", "stsd"]);
      if (!stsd) return null;
      // 버전(4)과 개수(4) 다음에 설명이 이어진다. 첫 설명만 본다.
      const { value: entry } = await boxesIn(file, stsd.bodyStart + 8, stsd.end).next();
      if (!entry) return null;
      const boxes = new Set<string>();
      let dolbyVision: DolbyVisionConfig | undefined;
      for await (const box of boxesIn(file, entry.bodyStart + VISUAL_ENTRY_FIELDS, entry.end)) {
        boxes.add(box.type);
        if (DOLBY_BOXES.has(box.type)) dolbyVision = await readDolbyVision(file, box);
      }
      return { boxes, dolbyVision };
    }
    return null;
  } finally {
    await file.close();
  }
};
