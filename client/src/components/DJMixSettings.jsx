// client/src/components/DJMixSettings.jsx
import React from 'react';
import { Disc3 } from 'lucide-react';

export function DJMixSettings({
  enabled,
  durationSec,
  onToggle,
  onDurationChange,
}) {
  return (
    <div className="p-4 rounded-2xl bg-[#12121A]/80 border border-white/10 backdrop-blur-md space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-[#A78BFA]/15 text-[#A78BFA]">
            <Disc3 size={18} />
          </div>
          <div>
            <p className="text-sm font-medium text-white">Chuyển bài kiểu DJ Mix</p>
            <p className="text-xs text-white/50">Hòa âm chồng 2 deck liền mạch không khoảng lặng</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onToggle(!enabled)}
          className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
            enabled ? 'bg-[#A78BFA]' : 'bg-white/15'
          }`}
        >
          <div
            className={`w-5 h-5 rounded-full bg-white transition-transform ${
              enabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {enabled && (
        <div className="space-y-1.5 pt-1">
          <div className="flex justify-between text-xs text-white/70">
            <span>Thời lượng giao thoa DJ</span>
            <span className="text-[#A78BFA] font-semibold">{durationSec} giây</span>
          </div>
          <input
            type="range"
            min={2}
            max={12}
            step={1}
            value={durationSec}
            onChange={(e) => onDurationChange(Number(e.target.value))}
            className="w-full accent-[#A78BFA] cursor-pointer"
          />
        </div>
      )}
    </div>
  );
}
