import React from 'react';
import { Disc3 } from 'lucide-react';

export function DJMixSettings({
  enabled,
  durationSec,
  onToggle,
  onDurationChange,
}) {
  return (
    <div className="p-6 rounded-3xl liquid-glass space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-400/25 flex items-center justify-center text-[#C4B5FD] flex-shrink-0">
            <Disc3 className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">Chuyển bài kiểu DJ Mix (2 Deck)</div>
            <div className="text-[11px] text-[#8E93A8] leading-snug mt-0.5">
              Phát chồng 2 bài hát liền mạch theo đường cong Equal-Power qua YouTube API — hoạt động ổn định trên mọi bài hát.
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onToggle(!enabled)}
          className={`w-12 h-6 rounded-full transition-colors p-0.5 flex-shrink-0 cursor-pointer border ${
            enabled
              ? 'bg-violet-500/80 border-violet-300/40'
              : 'bg-white/10 border-white/15'
          }`}
          aria-pressed={enabled}
        >
          <div
            className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
              enabled ? 'translate-x-6' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {enabled && (
        <div className="pt-3 border-t border-white/[0.08] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#9CA1B4]">Thời lượng hòa âm giao thoa giữa 2 bài</span>
            <span className="text-[#C4B5FD] font-bold tabular-nums">{durationSec} giây</span>
          </div>
          <input
            type="range"
            min={2}
            max={12}
            step={1}
            value={durationSec}
            onChange={(e) => onDurationChange(Number(e.target.value))}
            className="w-full liquid-range"
            style={{
              background: `linear-gradient(to right, #A78BFA 0%, #60A5FA ${((durationSec - 2) / 10) * 100}%, rgba(255,255,255,0.14) ${((durationSec - 2) / 10) * 100}%)`,
            }}
          />
          <div className="flex justify-between text-[10px] text-[#7E8296]">
            <span>2s (Nhanh gọn)</span>
            <span>6s (DJ chuẩn)</span>
            <span>12s (Hòa âm dài)</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default DJMixSettings;
