import React, { useEffect, useState } from 'react';
import { Timer, Clock, Hourglass, X, Check, Trash2, Plus } from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';

const CUSTOM_TIMES_KEY = 'aurora_custom_sleep_presets_v1';

const QUICK_PRESETS = [
  { id: null, label: 'Tắt' },
  { id: 15, label: '15 phút' },
  { id: 30, label: '30 phút' },
  { id: 60, label: '60 phút' },
  { id: 'track', label: 'Hết bài này' },
];

function loadSavedCustomTimes() {
  try {
    const raw = JSON.parse(localStorage.getItem(CUSTOM_TIMES_KEY) || '[]');
    if (Array.isArray(raw)) return raw.slice(0, 6);
  } catch {}
  return [];
}

function saveCustomTimeEntry(entry) {
  try {
    const list = loadSavedCustomTimes().filter((item) => item.key !== entry.key);
    const next = [entry, ...list].slice(0, 6);
    localStorage.setItem(CUSTOM_TIMES_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

function defaultClockValue() {
  const d = new Date(Date.now() + 45 * 60000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function SleepTimerModal() {
  const open = usePlayerStore((s) => s.sleepTimerModalOpen);
  const close = usePlayerStore((s) => s.closeSleepTimerModal);
  const targetTrack = usePlayerStore((s) => s.sleepTimerTargetTrack);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const sleepTimerEnd = usePlayerStore((s) => s.sleepTimerEnd);
  const sleepTimerPreset = usePlayerStore((s) => s.sleepTimerPreset);
  const sleepTimerLabel = usePlayerStore((s) => s.sleepTimerLabel);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);

  const [tab, setTab] = useState('duration'); // 'duration' | 'clock'
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('25');
  const [clockTime, setClockTime] = useState(defaultClockValue);
  const [savedCustoms, setSavedCustoms] = useState(loadSavedCustomTimes);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    setClockTime(defaultClockValue());
    const t = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(t);
  }, [open]);

  if (!open) return null;

  const activeTrack = targetTrack || currentTrack;

  const remainingSummary = () => {
    if (sleepTimerMode === 'track') return 'Sẽ dừng khi hết bài hiện tại';
    if (sleepTimerMode === 'time' && sleepTimerEnd) {
      const minsLeft = Math.max(1, Math.ceil((sleepTimerEnd - nowMs) / 60000));
      if (sleepTimerPreset === 'clock' && sleepTimerLabel) {
        return `Tắt lúc ${sleepTimerLabel} (còn ~${minsLeft} phút)`;
      }
      return `Còn ~${minsLeft} phút`;
    }
    return 'Đang tắt';
  };

  const applyCustomDuration = (e) => {
    e?.preventDefault?.();
    const h = Math.max(0, Math.min(23, parseInt(hours, 10) || 0));
    const m = Math.max(0, Math.min(599, parseInt(minutes, 10) || 0));
    const totalMins = h * 60 + m;
    if (totalMins < 1) return;

    const clamped = Math.min(1440, totalMins);
    const ch = Math.floor(clamped / 60);
    const cm = clamped % 60;
    const label = ch > 0 ? (cm > 0 ? `${ch}g ${cm}p` : `${ch} giờ`) : `${clamped}p`;
    const nextSaved = saveCustomTimeEntry({
      key: `m:${clamped}`,
      type: 'minutes',
      minutes: clamped,
      label,
    });
    setSavedCustoms(nextSaved);
    setSleepTimer({ type: 'minutes', minutes: clamped });
    close();
  };

  const applyCustomClock = (e) => {
    e?.preventDefault?.();
    if (!clockTime) return;
    const nextSaved = saveCustomTimeEntry({
      key: `c:${clockTime}`,
      type: 'clock',
      time: clockTime,
      label: `Lúc ${clockTime}`,
    });
    setSavedCustoms(nextSaved);
    setSleepTimer({ type: 'clock', time: clockTime });
    close();
  };

  const removeSavedCustom = (key) => {
    const next = savedCustoms.filter((x) => x.key !== key);
    setSavedCustoms(next);
    try {
      localStorage.setItem(CUSTOM_TIMES_KEY, JSON.stringify(next));
    } catch {}
  };

  return (
    <div
      onClick={close}
      className="fixed inset-0 h-[100dvh] z-[80] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0D0F18] border-t sm:border border-white/15 shadow-2xl p-5 safe-bottom space-y-4 max-h-[88dvh] overflow-y-auto overscroll-contain"
      >
        {/* Mobile Sheet Grabber */}
        <div className="sm:hidden w-10 h-1 rounded-full bg-white/20 mx-auto -mt-1 mb-1" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-white font-bold text-base">
              <Timer className="w-4 h-4 text-[#C4B5FD] flex-shrink-0" />
              <span>Hẹn giờ tắt nhạc</span>
            </div>
            <div className="text-xs text-[#9CA1B4] mt-0.5 truncate">
              {activeTrack ? activeTrack.title : 'Áp dụng cho trình phát hiện tại'}
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#9CA1B4] hover:text-white flex-shrink-0"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Status Pill */}
        <div className="px-3.5 py-2 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-between text-xs">
          <span className="text-[#9CA1B4]">Trạng thái:</span>
          <span className={sleepTimerMode ? 'text-emerald-300 font-semibold' : 'text-[#7E8296]'}>
            {remainingSummary()}
          </span>
        </div>

        {/* Quick Presets */}
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {QUICK_PRESETS.map((opt) => {
            const active =
              (opt.id === null && !sleepTimerMode) ||
              (opt.id === 'track' && sleepTimerMode === 'track') ||
              (typeof opt.id === 'number' && sleepTimerPreset === opt.id);
            return (
              <button
                key={String(opt.id)}
                type="button"
                onClick={() => {
                  setSleepTimer(opt.id);
                  close();
                }}
                className={`py-2 px-2 rounded-xl text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-violet-500/25 border-violet-400/50 text-white'
                    : 'bg-white/[0.04] border-white/[0.08] text-[#B2B7CA] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Saved Custom Timestamps (1-Tap Reuse) */}
        {savedCustoms.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#8E93A8]">Mốc bạn từng đặt</div>
            <div className="flex flex-wrap gap-1.5">
              {savedCustoms.map((item) => (
                <div
                  key={item.key}
                  className="inline-flex items-center rounded-full bg-violet-500/12 border border-violet-400/25 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSleepTimer(item);
                      close();
                    }}
                    className="px-3 py-1 text-xs font-medium text-[#E9D5FF] hover:bg-violet-500/20"
                  >
                    {item.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSavedCustom(item.key)}
                    className="pr-2 pl-1 py-1 text-[#9CA1B4] hover:text-red-300"
                    title="Xóa mốc này"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Custom Time Picker Tabs */}
        <div className="pt-2 border-t border-white/[0.08] space-y-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-white/[0.04] border border-white/[0.06]">
            <button
              type="button"
              onClick={() => setTab('duration')}
              className={`py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'duration'
                  ? 'bg-violet-500/25 text-white border border-violet-400/40'
                  : 'text-[#9CA1B4] hover:text-white border border-transparent'
              }`}
            >
              <Hourglass className="w-3.5 h-3.5" />
              <span>Tự nhập phút / giờ</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('clock')}
              className={`py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'clock'
                  ? 'bg-violet-500/25 text-white border border-violet-400/40'
                  : 'text-[#9CA1B4] hover:text-white border border-transparent'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Đặt đúng mốc giờ</span>
            </button>
          </div>

          {tab === 'duration' ? (
            <form onSubmit={applyCustomDuration} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA1B4]">Giờ (0 – 23)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={23}
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/15 text-white text-base font-bold text-center tabular-nums focus:outline-none focus:border-violet-400"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA1B4]">Phút (0 – 599)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={599}
                    value={minutes}
                    onChange={(e) => setMinutes(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/15 text-white text-base font-bold text-center tabular-nums focus:outline-none focus:border-violet-400"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[5, 10, 20, 45, 90, 120].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setHours(String(Math.floor(m / 60)));
                      setMinutes(String(m % 60));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-[#C4B5FD] font-medium"
                  >
                    <Plus className="w-2.5 h-2.5 inline mr-0.5" />
                    {m >= 60 ? `${m / 60} giờ${m % 60 ? ` ${m % 60}p` : ''}` : `${m}p`}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-2xl liquid-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                <span>Đặt hẹn giờ tùy chọn</span>
              </button>
            </form>
          ) : (
            <form onSubmit={applyCustomClock} className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-[11px] text-[#9CA1B4]">
                  Chọn chính xác mốc giờ muốn tự tắt nhạc (hỗ trợ cả qua nửa đêm):
                </span>
                <input
                  type="time"
                  value={clockTime}
                  onChange={(e) => setClockTime(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-black/40 border border-white/15 text-white text-xl font-bold text-center tabular-nums focus:outline-none focus:border-violet-400"
                  required
                />
              </label>
              <button
                type="submit"
                className="w-full py-2.5 rounded-2xl liquid-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                <span>Tắt nhạc đúng lúc {clockTime || '--:--'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
