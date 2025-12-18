import { Settings } from "lucide-react";

interface HeaderBarProps {
  onOpenOptions: () => void;
}

export const HeaderBar = ({ onOpenOptions }: HeaderBarProps) => {
  return (
    <header className="flex items-center justify-between mb-6">
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-emerald-400/70 to-sky-500/70 flex items-center justify-center text-slate-900 font-bold shadow-lg">
          E
        </div>
        <div>
          <h1 className="text-xl font-semibold">Encoder for Google Photo</h1>
          <p className="text-xs text-slate-400">
            HEVC/HDR10 transcoder · Metadata clone · Queue based
          </p>
        </div>
      </div>
      <button
        className="px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-sm hover:border-slate-500 shadow-md transition inline-flex items-center gap-2"
        onClick={onOpenOptions}
      >
        <Settings size={16} />
        옵션
      </button>
    </header>
  );
};
