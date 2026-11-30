import React, { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Volume2,
  VolumeX,
  Heart,
  ListMusic,
  Search,
  Library,
  Timer,
  MonitorOff,
  Maximize2,
  Trash2,
  X,
  Leaf,
} from 'lucide-react';
import { AUTO_DJ_MODES, usePlayerStore } from '../stores/usePlayerStore';
import { useProgressStore } from '../stores/useProgressStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { musicProvider } from '../providers/musicProvider';
import { formatTime } from '../utils/format';

const SLEEP_OPTIONS = [
  { id: null, label: 'Tắt' },
  { id: 15, label: '15p' },
  { id: 30, label: '30p' },
  { id: 60, label: '60p' },
  { id: 'track', label: 'Hết bài' },
];

export default function AfkMinimalPlayer() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const djMixMode = usePlayerStore((s) => s.djMixMode);
  const djMixEnabled = usePlayerStore((s) => s.djMixEnabled);
  const djMixDuration = usePlayerStore((s) => s.djMixDuration);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const cycleDjMixMode = usePlayerStore((s) => s.cycleDjMixMode);
  const cyclePlaybackRate = usePlayerStore((s) => s.cyclePlaybackRate);
  const playerError = usePlayerStore((s) => s.playerError);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const sleepTimerEnd = usePlayerStore((s) => s.sleepTimerEnd);
  const sleepTimerPreset = usePlayerStore((s) => s.sleepTimerPreset);
  const sleepTimerLabel = usePlayerStore((s) => s.sleepTimerLabel);
  const openSleepTimerModal = usePlayerStore((s) => s.openSleepTimerModal);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playList = usePlayerStore((s) => s.playList);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const setAfkMode = usePlayerStore((s) => s.setAfkMode);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);

  const currentTime = useProgressStore((s) => s.currentTime);
  const duration = useProgressStore((s) => s.duration);

  const favorites = useLibraryStore((s) => s.favorites);
  const playlists = useLibraryStore((s) => s.playlists);
  const history = useLibraryStore((s) => s.history);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const isFav = Boolean(currentTrack && favorites.some((f) => f.id === currentTrack.id));

  const [panel, setPanel] = useState('queue'); // 'queue' | 'search' | 'library'
  const [blackout, setBlackout] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Update remaining sleep timer display once every 5s only when active
  useEffect(() => {
    if (sleepTimerMode !== 'time' || !sleepTimerEnd) return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(t);
  }, [sleepTimerMode, sleepTimerEnd]);

  // Text-only quick search inside AFK mode
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      const items = await musicProvider.search(q, 'songs');
      setResults(items || []);
      setSearching(false);
    }, 450);
    return () => clearTimeout(timer);
  }, [query]);

  const sleepRemainingText = () => {
    if (sleepTimerMode === 'track') return 'Tắt sau bài này';
    if (sleepTimerMode === 'time' && sleepTimerEnd) {
      const minsLeft = Math.max(1, Math.ceil((sleepTimerEnd - nowMs) / 60000));
      if (sleepTimerPreset === 'clock' && sleepTimerLabel) {
        return `Tắt lúc ${sleepTimerLabel} (~${minsLeft}p)`;
      }
      return `Còn ~${minsLeft} phút`;
    }
    return null;
  };

  // Pure OLED Blackout Screen for overnight / AFK listening
  if (blackout) {
    return (
      <div
        onClick={() => setBlackout(false)}
        className="fixed inset-0 z-50 bg-black text-[#52525B] flex flex-col items-center justify-center p-6 select-none cursor-pointer"
      >
        <div className="text-center space-y-2 max-w-md">
          <div className="text-xs uppercase tracking-widest text-[#3F3F46]">
            {isPlaying ? 'Đang phát nhạc' : 'Đang tạm dừng'}
          </div>
          <div className="text-base font-medium text-[#71717A] truncate">
            {currentTrack ? `${currentTrack.title} — ${currentTrack.artist}` : 'Chưa chọn bài hát'}
          </div>
          {sleepRemainingText() && (
            <div className="text-xs text-[#52525B]">{sleepRemainingText()}</div>
          )}
          <div className="pt-6 text-[11px] text-[#3F3F46]">
            Chạm hoặc bấm bất kỳ đâu để sáng màn hình
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#000000] text-[#E4E4E7] flex flex-col safe-top safe-bottom">
      {/* Top Minimal Header */}
      <header className="border-b border-[#1E1E24] bg-[#08080A] px-4 py-3">
        <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
            <Leaf className="w-4 h-4" />
            <span>Chế độ Treo máy • Tối giản tài nguyên</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setBlackout(true)}
              className="px-3 py-1.5 rounded-lg bg-[#121216] hover:bg-[#1C1C22] border border-[#27272F] text-xs text-[#D4D4D8] inline-flex items-center gap-1.5"
              title="Làm tối đen màn hình hoàn toàn để treo máy"
            >
              <MonitorOff className="w-3.5 h-3.5" />
              <span>Tắt màn hình</span>
            </button>
            <button
              onClick={() => setAfkMode(false)}
              className="px-3 py-1.5 rounded-lg bg-[#27272F] hover:bg-[#32323D] text-xs font-medium text-white inline-flex items-center gap-1.5"
              title="Quay lại giao diện đầy đủ (Alt + M)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Giao diện đầy đủ</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 space-y-5">
        {playerError && (
          <div className="p-3 rounded-lg bg-[#220B0E] border border-[#4C141C] text-xs text-red-300">
            {playerError}
          </div>
        )}

        {/* Core Audio Player Box (Zero images, zero blur, zero animations) */}
        <section className="p-5 rounded-xl bg-[#0A0A0D] border border-[#1E1E24] space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] uppercase tracking-wider text-[#71717A]">
                {currentTrack ? (isPlaying ? 'Đang phát' : 'Tạm dừng') : 'Chờ chọn nhạc'}
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-white truncate mt-1">
                {currentTrack ? currentTrack.title : 'Chưa có bài hát nào'}
              </h1>
              <p className="text-sm text-[#A1A1AA] truncate mt-0.5">
                {currentTrack
                  ? currentTrack.artist
                  : 'Chọn bài trong Hàng đợi, Tìm nhanh hoặc Thư viện bên dưới'}
              </p>
            </div>
            {currentTrack && (
              <button
                onClick={() => toggleFavorite(currentTrack)}
                className="p-2 rounded-lg bg-[#141419] border border-[#23232B] text-[#A1A1AA] hover:text-white"
                title="Yêu thích"
              >
                <Heart className={`w-4 h-4 ${isFav ? 'fill-violet-400 text-violet-400' : ''}`} />
              </button>
            )}
          </div>

          {/* Simple Native Progress Bar */}
          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={currentTime}
              onChange={(e) => seekTo(Number(e.target.value))}
              disabled={!currentTrack}
              className="w-full h-1.5 accent-violet-400 cursor-pointer bg-[#1E1E24] rounded-lg"
            />
            <div className="flex justify-between text-xs text-[#71717A] tabular-nums">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* Playback Controls + Volume */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                onClick={toggleShuffle}
                className={`p-2 rounded-lg border ${
                  shuffle
                    ? 'bg-[#1D182E] border-violet-500/50 text-violet-300'
                    : 'bg-[#121216] border-[#23232B] text-[#A1A1AA] hover:text-white'
                }`}
                title="Trộn bài"
              >
                <Shuffle className="w-4 h-4" />
              </button>
              <button
                onClick={prevTrack}
                className="p-2 rounded-lg bg-[#121216] border border-[#23232B] text-white hover:bg-[#1B1B22]"
                title="Bài trước"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>
              <button
                onClick={togglePlay}
                disabled={!currentTrack}
                className="px-5 py-2.5 rounded-lg bg-white text-black font-semibold text-sm inline-flex items-center gap-2 disabled:opacity-40"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-4 h-4 fill-current" /> Tạm dừng
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" /> Phát
                  </>
                )}
              </button>
              <button
                onClick={() => nextTrack(false)}
                className="p-2 rounded-lg bg-[#121216] border border-[#23232B] text-white hover:bg-[#1B1B22]"
                title="Bài kế tiếp"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>
              <button
                onClick={cycleRepeat}
                className={`p-2 rounded-lg border relative ${
                  repeat !== 'off'
                    ? 'bg-[#1D182E] border-violet-500/50 text-violet-300'
                    : 'bg-[#121216] border-[#23232B] text-[#A1A1AA] hover:text-white'
                }`}
                title="Lặp lại"
              >
                <Repeat className="w-4 h-4" />
                {repeat === 'one' && (
                  <span className="text-[9px] font-bold absolute top-0.5 right-0.5">1</span>
                )}
              </button>
              <button
                onClick={cyclePlaybackRate}
                className={`px-2.5 py-2 rounded-lg border text-xs font-semibold ${
                  playbackRate !== 1
                    ? 'bg-[#1D182E] border-violet-500/50 text-violet-300'
                    : 'bg-[#121216] border-[#23232B] text-[#A1A1AA] hover:text-white'
                }`}
                title="Tốc độ phát"
              >
                {playbackRate}x
              </button>
              <button
                onClick={cycleDjMixMode}
                className={`px-2.5 py-2 rounded-lg border text-xs font-medium ${
                  djMixEnabled
                    ? 'bg-[#1D182E] border-violet-500/50 text-violet-300'
                    : 'bg-[#121216] border-[#23232B] text-[#A1A1AA] hover:text-white'
                }`}
                title="Đổi chế độ Auto DJ kiểu Mixxx (Chuẩn / Lounge / Club / Tắt)"
              >
                Auto DJ: {djMixEnabled ? `${AUTO_DJ_MODES[djMixMode]?.shortLabel || 'Tùy chỉnh'} ${djMixDuration}s` : 'Tắt'}
              </button>
            </div>

            <div className="hidden sm:flex items-center gap-2">
              <button
                onClick={toggleMute}
                className="p-2 rounded-lg bg-[#121216] border border-[#23232B] text-[#A1A1AA] hover:text-white"
                title="Tắt tiếng"
              >
                {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={isMuted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-24 h-1.5 accent-violet-400 cursor-pointer"
              />
              <span className="text-xs text-[#71717A] w-8 tabular-nums text-right">
                {isMuted ? 0 : volume}%
              </span>
            </div>
          </div>

          {/* Sleep Timer Bar */}
          <div className="pt-3 border-t border-[#1A1A20] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-[#A1A1AA]">
              <Timer className="w-3.5 h-3.5 text-violet-400" />
              <span>Hẹn giờ tắt:</span>
              {sleepRemainingText() && (
                <span className="text-emerald-400 font-medium">({sleepRemainingText()})</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SLEEP_OPTIONS.map((opt) => {
                const active =
                  (opt.id === null && !sleepTimerMode) ||
                  (opt.id === 'track' && sleepTimerMode === 'track') ||
                  (typeof opt.id === 'number' && sleepTimerPreset === opt.id);
                return (
                  <button
                    key={String(opt.id)}
                    onClick={() => setSleepTimer(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs border ${
                      active
                        ? 'bg-[#1D182E] border-violet-500/60 text-violet-200 font-semibold'
                        : 'bg-[#121216] border-[#23232B] text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => openSleepTimerModal(currentTrack)}
                className={`px-2.5 py-1.5 rounded-lg text-xs border font-medium ${
                  sleepTimerPreset === 'custom' || sleepTimerPreset === 'clock'
                    ? 'bg-[#1D182E] border-violet-400/70 text-violet-200 font-semibold'
                    : 'bg-[#121216] border-violet-500/35 text-violet-300 hover:bg-[#1D182E]'
                }`}
                title="Tự đặt bất kỳ số phút hoặc mốc giờ cụ thể nào"
              >
                {sleepTimerPreset === 'custom' || sleepTimerPreset === 'clock'
                  ? `Tùy chọn (${sleepTimerLabel})`
                  : 'Tùy chọn...'}
              </button>
            </div>
          </div>
        </section>

        {/* Text-Only Navigation Tabs (Queue / Search / Library) */}
        <section className="rounded-xl bg-[#0A0A0D] border border-[#1E1E24] overflow-hidden">
          <div className="flex border-b border-[#1E1E24]">
            {[
              { id: 'queue', label: `Hàng đợi (${queue.length})`, icon: ListMusic },
              { id: 'search', label: 'Tìm nhanh', icon: Search },
              { id: 'library', label: 'Thư viện', icon: Library },
            ].map((t) => {
              const Icon = t.icon;
              const active = panel === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setPanel(t.id)}
                  className={`flex-1 py-2.5 px-3 text-xs font-medium inline-flex items-center justify-center gap-1.5 border-b-2 ${
                    active
                      ? 'border-violet-400 text-white bg-[#121218]'
                      : 'border-transparent text-[#8E8E98] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-3 max-h-[42dvh] sm:max-h-[380px] overflow-y-auto overscroll-contain space-y-1">
            {/* QUEUE TAB */}
            {panel === 'queue' && (
              <>
                {queue.length === 0 ? (
                  <p className="text-xs text-[#71717A] text-center py-8">
                    Hàng đợi đang trống. Chuyển sang tab “Tìm nhanh” hoặc “Thư viện” để chọn nhạc.
                  </p>
                ) : (
                  queue.map((item, idx) => {
                    const isActive = idx === currentIndex;
                    return (
                      <div
                        key={`${item.id}-${idx}`}
                        onClick={() => playTrack(item, queue, false)}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg cursor-pointer text-xs ${
                          isActive
                            ? 'bg-[#1D182E] text-white border border-violet-500/40'
                            : 'hover:bg-[#141419] text-[#D4D4D8]'
                        }`}
                      >
                        <div className="min-w-0 flex-1 flex items-center gap-2.5">
                          <span className="text-[#71717A] w-5 text-right tabular-nums">{idx + 1}.</span>
                          <div className="min-w-0 flex-1">
                            <div className={`truncate font-medium ${isActive ? 'text-violet-300' : 'text-white'}`}>
                              {item.title}
                            </div>
                            <div className="truncate text-[11px] text-[#71717A]">{item.artist}</div>
                          </div>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFromQueue(idx);
                          }}
                          className="p-1.5 text-[#71717A] hover:text-red-400"
                          title="Xóa khỏi hàng đợi"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </>
            )}

            {/* TEXT-ONLY SEARCH TAB */}
            {panel === 'search' && (
              <div className="space-y-3">
                <div className="relative">
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Gõ tên bài hát, nghệ sĩ, nhạc remix (không tải ảnh để tiết kiệm RAM)..."
                    className="w-full px-3 py-2 pr-8 rounded-lg bg-[#050507] border border-[#27272F] text-xs text-white focus:outline-none focus:border-violet-400"
                  />
                  {query && (
                    <button
                      onClick={() => setQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {searching && <p className="text-xs text-[#71717A] text-center py-4">Đang tìm...</p>}
                {!searching && query.trim() && results.length === 0 && (
                  <p className="text-xs text-[#71717A] text-center py-4">Không tìm thấy kết quả.</p>
                )}

                <div className="space-y-1">
                  {results.map((track, idx) => (
                    <button
                      key={`${track.id}-${idx}`}
                      onClick={() => playTrack(track, results, false)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg hover:bg-[#141419] text-left text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-white">{track.title}</div>
                        <div className="truncate text-[11px] text-[#71717A]">{track.artist}</div>
                      </div>
                      <span className="text-[11px] text-[#71717A] tabular-nums">
                        {track.duration || (track.durationSeconds ? formatTime(track.durationSeconds) : '')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TEXT-ONLY LIBRARY TAB */}
            {panel === 'library' && (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap gap-2">
                  {favorites.length > 0 && (
                    <button
                      onClick={() => playList(favorites, 0, false)}
                      className="px-3 py-2 rounded-lg bg-[#141419] hover:bg-[#1E1E26] border border-[#27272F] text-white font-medium"
                    >
                      ▶ Phát Yêu thích ({favorites.length} bài)
                    </button>
                  )}
                  {history.length > 0 && (
                    <button
                      onClick={() => playList(history, 0, false)}
                      className="px-3 py-2 rounded-lg bg-[#141419] hover:bg-[#1E1E26] border border-[#27272F] text-white font-medium"
                    >
                      ▶ Phát Lịch sử gần đây ({history.length} bài)
                    </button>
                  )}
                </div>

                {playlists.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] uppercase tracking-wider text-[#71717A] px-1">
                      Playlist của bạn
                    </div>
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        onClick={() => pl.tracks?.length && playList(pl.tracks, 0, false)}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-[#111116] hover:bg-[#191922] border border-[#1E1E26] text-left"
                      >
                        <span className="font-medium text-white truncate">{pl.title}</span>
                        <span className="text-[#71717A]">{pl.tracks?.length || 0} bài</span>
                      </button>
                    ))}
                  </div>
                )}

                {favorites.length === 0 && playlists.length === 0 && history.length === 0 && (
                  <p className="text-[#71717A] text-center py-6">
                    Thư viện trống. Hãy dùng tab “Tìm nhanh” để tìm và phát bài hát đầu tiên.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

        <p className="text-center text-[11px] text-[#52525B]">
          Mẹo: Nhấn <kbd className="px-1.5 py-0.5 rounded bg-[#141419] border border-[#27272F] text-[#A1A1AA]">Alt + M</kbd> để bật/tắt nhanh Chế độ Treo máy bất cứ lúc nào. Nhạc vẫn chạy liền mạch khi chuyển chế độ hoặc thu nhỏ tab.
        </p>
      </main>
    </div>
  );
}
