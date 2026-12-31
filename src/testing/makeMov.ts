/** 테스트용 MOV 파일의 상자를 만든다. 재생할 수 있는 영상은 아니다. */
const box = (type: string, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(body.length + 8, 0);
  header.write(type, 4, "latin1");
  return Buffer.concat([header, body]);
};

const track = (kind: "vide" | "soun", entry: Buffer) =>
  box(
    "trak",
    box("tkhd", Buffer.alloc(84)),
    box(
      "mdia",
      box("hdlr", Buffer.alloc(8), Buffer.from(kind, "latin1"), Buffer.alloc(12)),
      box("minf", box("stbl", box("stsd", Buffer.alloc(8), entry)))
    )
  );

/** Dolby Vision 설정 상자의 내용. */
export const dolbyConfig = (profile: number, compatibility: number): Buffer =>
  Buffer.concat([Buffer.from([1, 0, profile << 1, 0x2d, compatibility << 4]), Buffer.alloc(19)]);

/**
 * 오디오 트랙 하나와 영상 트랙 하나가 있는 MOV를 만든다.
 * boxes는 영상 설명 안에 넣을 상자다. mediaBytes만큼 영상 데이터 자리를 앞에 둔다.
 */
export const makeMov = (
  boxes: Record<string, Buffer>,
  { mediaBytes = 0, wideMedia = false } = {}
): Buffer => {
  const children = Object.entries(boxes).map(([type, body]) => box(type, body));
  const media = Buffer.alloc(mediaBytes);
  let mdat = box("mdat", media);
  if (wideMedia) {
    // 4GB가 넘는 영상처럼 크기를 64비트로 적는다.
    const header = Buffer.alloc(16);
    header.writeUInt32BE(1, 0);
    header.write("mdat", 4, "latin1");
    header.writeBigUInt64BE(BigInt(mediaBytes + 16), 8);
    mdat = Buffer.concat([header, media]);
  }
  return Buffer.concat([
    box("ftyp", Buffer.from("qt  ", "latin1")),
    mdat,
    box(
      "moov",
      box("mvhd", Buffer.alloc(100)),
      track("soun", box("mp4a", Buffer.alloc(78), box("clli", Buffer.alloc(4)))),
      track("vide", box("hvc1", Buffer.alloc(78), box("hvcC", Buffer.alloc(23)), ...children))
    )
  ]);
};
