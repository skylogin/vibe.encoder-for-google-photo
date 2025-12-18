import { useRef, useState } from "react";

interface DropZoneProps {
  onFiles: (files: FileList | null) => void;
  onAttach: () => void;
}

export const DropZone = ({ onFiles, onAttach }: DropZoneProps) => {
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    onFiles(event.dataTransfer.files);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };

  return (
    <section
      ref={zoneRef}
      className={`relative rounded-2xl bg-slate-900/80 p-8 flex flex-col justify-center items-center text-center overflow-hidden transition border-2 min-h-[230px] ${
        dragging
          ? "border-emerald-400 shadow-[0_0_0_8px_rgba(16,185,129,0.15)]"
          : "border-dashed border-slate-700"
      }`}
      onDragOver={(e) => e.preventDefault()}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDrop={onDrop}
    >
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-br from-emerald-500/5 via-sky-500/5 to-transparent" />
      {!dragging && (
        <div className="relative z-10 max-w-xl space-y-3">
          <p className="text-sm uppercase tracking-[0.2em] text-emerald-300/80">Drop to enqueue</p>
          <h2 className="text-2xl font-semibold">iPhone HEVC/HDR10 영상을 넣어주세요</h2>
          <p className="text-sm text-slate-400">
            파일을 끌어놓거나 첨부 버튼을 눌러 큐에 추가합니다. 옵션은 다음 작업부터 적용됩니다.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              className="px-5 py-2.5 rounded-xl bg-emerald-500 text-slate-900 font-semibold hover:bg-emerald-400 shadow-lg shadow-emerald-500/20 transition"
              onClick={onAttach}
            >
              첨부
            </button>
            <span className="text-xs text-slate-500">또는 파일을 드래그 앤 드롭</span>
          </div>
        </div>
      )}
      {dragging && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 z-20 bg-slate-900/70 backdrop-blur-sm animate-pulse">
          <div className="text-emerald-300 font-semibold text-lg">여기에 놓아 큐에 추가</div>
          <div className="text-slate-300 text-sm">놓으면 바로 대기큐에 들어갑니다</div>
        </div>
      )}
    </section>
  );
};
