import React from 'react';
import { Disc3, Sliders, SlidersHorizontal, FastForward } from 'lucide-react';
import { AUTO_DJ_MODES, CROSSFADER_CURVES } from '../stores/usePlayerStore';

const MODE_LIST = [
  AUTO_DJ_MODES.smooth,
  AUTO_DJ_MODES.lounge,
  AUTO_DJ_MODES.club,
  AUTO_DJ_MODES.off,
];

const CURVE_LIST = Object.values(CROSSFADER_CURVES);

function CurvePreviewSvg({ curveId, active }) {
  const outPath =
    curveId === 'linear'
      ? 'M 2 4 L 46 20'
      : curveId === 'fast_cut'
      ? 'M 2 4 Q 34 4 46 20'
      : 'M 2 4 Q 24 4 46 20';
  const inPath =
    curveId === 'linear'
      ? 'M 2 20 L 46 4'
      : curveId === 'fast_cut'
      ? 'M 2 20 Q 14 4 46 4'
      : 'M 2 20 Q 24 4 46 4';

  return (
    <svg viewBox="0 0 48 24" className="w-11 h-5 flex-shrink-0" aria-hidden="true">
      <path
        d={outPath}
        fill="none"
        stroke={active ? '#A78BFA' : 'rgba(255,255,255,0.35)'}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d={inPath}
        fill="none"
        stroke={active ? '#60A5FA' : 'rgba(255,255,255,0.22)'}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function DJMixSettings({
  mode = 'smooth',
  enabled = true,
  durationSec = 6,
  curve = 'equal_power',
  outroTrim = 2,
  isCrossfading = false,
  crossfadeProgress = 0,
  crossfadeStage = null,
  canFadeNow = false,
  onModeChange,
  onToggle,
  onDurationChange,
  onCurveChange,
  onOutroTrimChange,
  onFadeNow,
}) {
  return (
    <div className="p-6 rounded-3xl liquid-glass space-y-5">
      {/* Header + Master Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-400/25 flex items-center justify-center text-[#C4B5FD] flex-shrink-0">
            <Disc3 className={`w-4 h-4 ${isCrossfading ? 'animate-spin' : ''}`} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-white">Auto DJ kiểu Mixxx (2 Deck)</span>
              {isCrossfading && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 tabular-nums">
                  {crossfadeStage === 'preparing'
                    ? 'Đang nạp Deck...'
                    : `Đang hòa âm ${crossfadeProgress}%`}
                </span>
              )}
              {mode === 'custom' && enabled && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-violet-500/20 border border-violet-400/30 text-[#C4B5FD]">
                  Tùy chỉnh
                </span>
              )}
            </div>
            <div className="text-[11px] text-[#8E93A8] leading-snug mt-0.5">
              Hòa âm chồng 2 deck trực tiếp qua YouTube API với 3 đường cong Crossfader & bỏ đoạn lặng cuối bài.
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canFadeNow && (
            <button
              type="button"
              onClick={onFadeNow}
              disabled={isCrossfading}
              className="px-3 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-[#E9D5FF] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              title="Hòa âm chuyển ngay sang bài tiếp theo kiểu Mixxx Fade Now"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>Fade ngay</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggle?.(!enabled)}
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
      </div>

      {/* Live Deck A -> Deck B Mixxx Crossfader Meter */}
      {isCrossfading && (
        <div className="p-3 rounded-2xl bg-violet-500/10 border border-violet-400/25 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums">
            <span className="text-[#C4B5FD]">Deck cũ ({Math.max(0, 100 - crossfadeProgress)}%)</span>
            <span className="text-emerald-300">
              {crossfadeStage === 'preparing' ? 'Đang mở luồng Deck mới...' : `Hòa âm ${crossfadeProgress}%`}
            </span>
            <span className="text-[#93C5FD]">Deck mới ({crossfadeProgress}%)</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-violet-400 via-fuchsia-400 to-sky-400 transition-[width] duration-100"
              style={{ width: `${crossfadeProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* 4 Preset Modes (Mixxx Auto DJ Styles) */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-[#9CA1B4] flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-[#C4B5FD]" />
          <span>Chế độ Auto DJ theo dòng nhạc</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {MODE_LIST.map((preset) => {
            const active = mode === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onModeChange?.(preset.id)}
                className={`text-left p-3 rounded-2xl border transition-all ${
                  active
                    ? 'liquid-pill-active'
                    : 'bg-black/25 border-white/[0.08] hover:border-white/20 text-[#D2D6E6]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{preset.label}</span>
                  {preset.enabled && (
                    <span className="text-[10px] font-mono text-[#C4B5FD] tabular-nums">
                      {preset.duration}s • -{preset.outroTrim}s
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#9CA1B4] mt-0.5 leading-relaxed">{preset.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fine-Tuning Desk (Curves + Duration + Outro Trim) */}
      {enabled && (
        <div className="pt-4 border-t border-white/[0.08] space-y-4">
          {/* Crossfader Curve Selector */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#9CA1B4] flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#93C5FD]" />
              <span>Đường cong Crossfader (Mixxx Curve)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {CURVE_LIST.map((c) => {
                const active = curve === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onCurveChange?.(c.id)}
                    className={`p-2.5 rounded-2xl border text-left transition-all flex flex-col gap-1.5 ${
                      active
                        ? 'liquid-pill-active'
                        : 'bg-black/25 border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">{c.label}</span>
                      <CurvePreviewSvg curveId={c.id} active={active} />
                    </div>
                    <span className="text-[10px] text-[#9CA1B4] leading-snug">{c.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Crossfade Duration Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#9CA1B4]">Thời lượng giao thoa giữa 2 bài</span>
              <span className="text-[#C4B5FD] font-bold tabular-nums">{durationSec} giây</span>
            </div>
            <input
              type="range"
              min={2}
              max={12}
              step={1}
              value={durationSec}
              onChange={(e) => onDurationChange?.(Number(e.target.value))}
              className="w-full liquid-range"
              style={{
                background: `linear-gradient(to right, #A78BFA 0%, #60A5FA ${((durationSec - 2) / 10) * 100}%, rgba(255,255,255,0.14) ${((durationSec - 2) / 10) * 100}%)`,
              }}
            />
            <div className="flex justify-between text-[10px] text-[#7E8296]">
              <span>2s (Club cắt nhanh)</span>
              <span>6s (DJ chuẩn)</span>
              <span>12s (Lounge dài)</span>
            </div>
          </div>

          {/* Outro Trim Slider (Lyrics-Safe) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#9CA1B4]">Bỏ khoảng lặng cuối bài (Outro Trim)</span>
              <span className="text-[#93C5FD] font-bold tabular-nums">
                {outroTrim > 0 ? `Sớm ${outroTrim} giây` : 'Tắt (0s)'}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              step={1}
              value={outroTrim}
              onChange={(e) => onOutroTrimChange?.(Number(e.target.value))}
              className="w-full liquid-range"
              style={{
                background: `linear-gradient(to right, #60A5FA 0%, #A78BFA ${(outroTrim / 10) * 100}%, rgba(255,255,255,0.14) ${(outroTrim / 10) * 100}%)`,
              }}
            />
            <p className="text-[11px] text-[#7E8296] leading-snug">
              Chỉ bỏ đoạn im ắng cuối video YouTube — luôn phát bài mới từ giây 0:00 để giữ trọn khúc dạo đầu và đồng bộ lời bài hát chính xác 100%.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export default DJMixSettings;
