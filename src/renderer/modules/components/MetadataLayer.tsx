import { useEffect, useMemo } from "react";

export const MetadataLayer = ({
  title,
  path,
  data,
  onClose,
  onLoad
}: {
  title: string;
  path: string;
  data: Record<string, unknown> | null;
  onClose: () => void;
  onLoad: (path: string) => Promise<void>;
}) => {
  useEffect(() => {
    onLoad(path);
  }, [path, onLoad]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  const { important, others } = useMemo(() => splitMetadata(data), [data]);

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-[720px] max-h-[80vh] shadow-xl flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div>
            <div className="text-sm font-semibold text-slate-100">{title}</div>
            <div className="text-xs text-slate-500 truncate max-w-[600px]">{path}</div>
          </div>
          <button className="text-slate-400 hover:text-slate-200" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="flex-1 overflow-auto px-4 py-3 text-xs text-slate-200 bg-slate-950/70 space-y-4">
          {!data && <div className="text-slate-500">불러오는 중...</div>}
          {data && (
            <>
              <div>
                <div className="text-[11px] text-slate-400 mb-1">주요 정보</div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {important.map(({ label, value }) => (
                    <div key={label} className="border-b border-slate-800 pb-1">
                      <div className="text-slate-400">{label}</div>
                      <div className="text-slate-100 break-all">{value ?? "-"}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400 mb-1">그 외</div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {others.map(({ key, value }) => (
                    <div key={key} className="border-b border-slate-800 pb-1">
                      <div className="text-slate-400">{key}</div>
                      <div className="text-slate-100 break-all">
                        {typeof value === "object" ? JSON.stringify(value) : String(value)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const splitMetadata = (data: Record<string, unknown> | null) => {
  if (!data) return { important: [] as Array<{ label: string; value: string }>, others: [] as Array<{ key: string; value: unknown }> };
  const get = (keys: string[]) => keys.map((k) => data[k]).find((v) => v !== undefined);
  const important: Array<{ label: string; value: string }> = [];
  const push = (label: string, val?: unknown) => important.push({ label, value: val === undefined ? "-" : String(val) });

  push("파일 경로", data["SourceFile"]);
  push("파일명", data["FileName"]);
  push("파일 크기", data["FileSize"]);
  push("생성일", data["CreateDate"] ?? data["FileCreateDate"]);
  push("수정일", data["ModifyDate"] ?? data["FileModifyDate"]);
  push("파일 타입", data["FileType"]);
  push("MIME 타입", data["MIMEType"]);
  push("확장자", data["FileTypeExtension"] ?? data["FileExtension"]);
  push("영상 길이", data["Duration"] ?? data["MediaDuration"]);
  const width = get(["ImageWidth", "SourceImageWidth"]);
  const height = get(["ImageHeight", "SourceImageHeight"]);
  push("영상 크기", width && height ? `${width} x ${height}` : undefined);
  push("코덱", data["VideoCodec"] ?? data["CompressorName"]);
  push("압축 정보", data["Compression"] ?? data["CodecID"]);
  push("촬영 기기 메이커", data["Make"]);
  push("촬영 기기 모델", data["Model"]);
  const lat = data["GPSLatitude"];
  const lon = data["GPSLongitude"];
  push("GPS", lat !== undefined && lon !== undefined ? `${lat}, ${lon}` : undefined);

  const importantKeys = new Set(important.map((i) => i.label));
  const usedKeys = new Set<string>([
    "SourceFile",
    "FileName",
    "FileSize",
    "CreateDate",
    "FileCreateDate",
    "ModifyDate",
    "FileModifyDate",
    "FileType",
    "MIMEType",
    "FileTypeExtension",
    "FileExtension",
    "Duration",
    "MediaDuration",
    "ImageWidth",
    "ImageHeight",
    "SourceImageWidth",
    "SourceImageHeight",
    "VideoCodec",
    "CompressorName",
    "Compression",
    "CodecID",
    "Make",
    "Model",
    "GPSLatitude",
    "GPSLongitude"
  ]);
  const others = Object.entries(data)
    .filter(([k]) => !usedKeys.has(k))
    .map(([key, value]) => ({ key, value }));

  return { important, others };
};
