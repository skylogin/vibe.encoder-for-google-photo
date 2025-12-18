import { useEffect, useMemo } from "react";

interface DiffRow {
  key: string;
  source?: unknown;
  encoded?: unknown;
  status: "match" | "diff" | "missing";
}

export const MetadataDiffLayer = ({
  title,
  rows,
  onClose
}: {
  title: string;
  rows: DiffRow[];
  onClose: () => void;
}) => {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  const { important, others } = useMemo(() => splitDiff(rows), [rows]);

  const badge = (status: DiffRow["status"]) => {
    const map: Record<DiffRow["status"], string> = {
      match: "bg-emerald-600/20 text-emerald-200",
      diff: "bg-amber-600/20 text-amber-200",
      missing: "bg-rose-600/20 text-rose-200"
    };
    return map[status];
  };

  const renderRows = (list: DiffRow[]) =>
    list.map((row) => (
      <div
        key={row.key}
        className="grid grid-cols-6 gap-2 items-start border-b border-slate-800 pb-2"
      >
        <div className="col-span-2 break-all">
          <div className="text-slate-400">{row.key}</div>
          <span className={`text-[11px] px-2 py-0.5 rounded-full ${badge(row.status)}`}>
            {row.status}
          </span>
        </div>
        <div className="col-span-2 text-slate-100 break-all">
          {row.source === undefined ? <span className="text-slate-600">-</span> : Stringify(row.source)}
        </div>
        <div className="col-span-2 text-slate-100 break-all">
          {row.encoded === undefined ? <span className="text-slate-600">-</span> : Stringify(row.encoded)}
        </div>
      </div>
    ));

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-[760px] max-h-[80vh] shadow-xl flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="text-sm font-semibold text-slate-100">{title}</div>
          <button className="text-slate-400 hover:text-slate-200" onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="flex-1 overflow-auto px-4 py-3 text-xs text-slate-200 bg-slate-950/70 space-y-4">
          {rows.length === 0 && <div className="text-slate-500">비교할 데이터가 없습니다.</div>}
          {important.length > 0 && (
            <div>
              <div className="text-[11px] text-slate-400 mb-1">주요 정보</div>
              {renderRows(important)}
            </div>
          )}
          {others.length > 0 && (
            <div>
              <div className="text-[11px] text-slate-400 mb-1">그 외</div>
              {renderRows(others)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const IMPORTANT_KEYS = new Set([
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

const splitDiff = (rows: DiffRow[]) => {
  const important = rows.filter((r) => IMPORTANT_KEYS.has(r.key));
  const others = rows.filter((r) => !IMPORTANT_KEYS.has(r.key));
  return { important, others };
};

const Stringify = (value: unknown) => {
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
};
