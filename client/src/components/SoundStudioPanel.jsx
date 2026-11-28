import React from 'react';
import { Sliders, Waves, Shuffle, Sparkles } from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { SOUND_MODES, MIX_MODES } from '../audio/soundEngine';

const SOUND_LIST = Object.values(SOUND_MODES);
const MIX_LIST = Object.values(MIX_MODES);

export default function SoundStudioPanel() {
  const soundMode = usePlayerStore((s) => s.soundMode);
  const customEq = usePlayerStore((s) => s.customEq);
  const reverbAmount = usePlayerStore((s) => s.reverbAmount);
  const mixMode = usePlayerStore((s) => s.mixMode);
  const currentTrack = usePlayerStore((s) => s.currentTrack);

  const setSoundMode = usePlayerStore((s) => s.setSoundMode);
  const setCustomEqBand = usePlayerStore((s) => s.setCustomEqBand);
  const setReverbAmount = usePlayerStore((s) => s.setReverbAmount);
  const setMixMode = usePlayerStore((s) => s.setMixMode);

  const isYouTubeTrack = Boolean(currentTrack?.videoId);

  return (
    <div className="w-full max-w-2xl h-full overflow-y-auto no-scrollbar py-3 space-y-5 text-left">
      <div className="p-4 sm:p-5 rounded-3xl liquid-glass space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#C4B5FD]" />
            <h3 className="text-sm font-bold text-white">Chế độ âm thanh, EQ & Vang</h3>
          </div>
          <span className="text-[11px] text-[#C4B5FD] font-semibold">
            Vang: {Math.round((reverbAmount || 0) * 100)}%
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {SOUND_LIST.map((m) => {
            const active = soundMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSoundMode(m.id)}
                className={`px-3 py-2 rounded-2xl text-xs font-medium text-left transition-all ${
                  active ? 'liquid-pill-active' : 'liquid-pill'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-3 pt-1">
          {[
            { key: 'low', label: 'Bass (150Hz)' },
            { key: 'mid', label: 'Mid (1.1kHz)' },
            { key: 'high', label: 'Treble (4.5kHz)' },
          ].map((band) => {
            const val = customEq?.[band.key] ?? 0;
            return (
              <div key={band.key} className="p-2.5 rounded-2xl bg-black/35 border border-white/[0.06] space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9CA1B4] truncate">{band.label}</span>
                  <span className="text-white font-mono tabular-nums">
                    {val > 0 ? `+${val}` : val}dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-8}
                  max={8}
                  step={0.5}
                  value={val}
                  onChange={(e) => setCustomEqBand(band.key, Number(e.target.value))}
                  className="w-full liquid-range"
                />
              </div>
            );
          })}
        </div>

        <div className="p-3 rounded-2xl bg-black/35 border border-white/[0.06] space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#D2D6E6] font-medium">
              <Waves className="w-3.5 h-3.5 text-[#93C5FD]" />
              Độ vang không gian (Reverb / Echo)
            </span>
            <span className="text-white font-mono tabular-nums">
              {Math.round((reverbAmount || 0) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={65}
            step={1}
            value={Math.round((reverbAmount || 0) * 100)}
            onChange={(e) => setReverbAmount(Number(e.target.value) / 100)}
            className="w-full liquid-range"
          />
          {isYouTubeTrack && (
            <p className="text-[11px] text-[#8E93A8] leading-snug">
              Lưu ý: Luồng YouTube IFrame bị trình duyệt khóa can thiệp EQ/Vang trực tiếp (áp dụng đầy đủ trên luồng âm thanh trực tiếp Audius); hiệu ứng chuyển tiếp & phối bài hoạt động trên mọi bài hát.
            </p>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-5 rounded-3xl liquid-glass space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shuffle className="w-4 h-4 text-[#93C5FD]" />
            <h3 className="text-sm font-bold text-white">Chuyển tiếp & Tự động phối bài (Apple Music)</h3>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
            <Sparkles className="w-3 h-3" /> {MIX_MODES[mixMode]?.label || 'Chuyển mượt'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {MIX_LIST.map((mm) => {
            const active = mixMode === mm.id;
            return (
              <button
                key={mm.id}
                type="button"
                onClick={() => setMixMode(mm.id)}
                className={`p-3 rounded-2xl border text-left transition-all space-y-1 ${
                  active ? 'liquid-pill-active' : 'bg-black/30 border-white/[0.07] hover:border-white/20'
                }`}
              >
                <div className="text-xs font-bold text-white">{mm.label}</div>
                <div className="text-[11px] text-[#9CA1B4] leading-snug">{mm.desc}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
