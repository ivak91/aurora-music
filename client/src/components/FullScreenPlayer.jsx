import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  Shuffle,
  Repeat,
  Mic2,
  ListMusic,
  Disc3,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useProgressStore } from '../stores/useProgressStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { musicProvider } from '../providers/musicProvider';
import { formatTime, parseLrc } from '../utils/format';

export default function FullScreenPlayer() {
  const isFullScreen = usePlayerStore((s) => s.isFullScreen);
  const fullScreenTab = usePlayerStore((s) => s.fullScreenTab);
  const setFullScreen = usePlayerStore((s) => s.setFullScreen);
  const setFullScreenTab = usePlayerStore((s) => s.setFullScreenTab);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const playerError = usePlayerStore((s) => s.playerError);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);

  const currentTime = useProgressStore((s) => s.currentTime);
  const duration = useProgressStore((s) => s.duration);
  const isFav = useLibraryStore((s) => currentTrack && s.favorites.some((f) => f.id === currentTrack.id));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const [lyricsData, setLyricsData] = useState(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const activeLineRef = useRef(null);

  const loadLyrics = useCallback((track) => {
    if (!track?.id) return;
    let cancelled = false;
    setLyricsLoading(true);
    setLyricsData(null);
    musicProvider.getLyrics(track).then((res) => {
      if (!cancelled) {
        setLyricsData(res);
        setLyricsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!currentTrack?.id) return;
    return loadLyrics(currentTrack);
  }, [currentTrack?.id, loadLyrics]);

  const parsedLyrics = useMemo(() => parseLrc(lyricsData?.syncedLyrics), [lyricsData?.syncedLyrics]);

  const activeLineIndex = useMemo(() => {
    if (!parsedLyrics.length) return -1;
    let idx = -1;
    for (let i = 0; i < parsedLyrics.length; i++) {
      if (currentTime >= parsedLyrics[i].time) idx = i;
      else break;
    }
    return idx;
  }, [parsedLyrics, currentTime]);

  useEffect(() => {
    if (fullScreenTab === 'lyrics' && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLineIndex, fullScreenTab]);

  if (!isFullScreen || !currentTrack) return null;

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 bg-[#06070B] flex flex-col overflow-hidden">
      {/* Adaptive album-art atmosphere with dark obsidian vignette (prevents bright washout) */}
      <div
        className="absolute inset-0 opacity-30 blur-[80px] scale-125 pointer-events-none transition-all duration-700"
        style={{
          backgroundImage: currentTrack.thumbnail ? `url(${currentTrack.thumbnail})` : undefined,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 25%, rgba(8,9,15,0.45) 0%, rgba(6,7,11,0.84) 68%, rgba(4,5,9,0.95) 100%)',
        }}
      />

      {/* Header */}
      <div className="relative z-10 flex items-center justify-between px-5 pt-5 pb-3">
        <button
          onClick={() => setFullScreen(false)}
          className="p-2.5 rounded-full liquid-btn-ghost"
          title="Thu gọn"
        >
          <ChevronDown className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1 p-1 rounded-full liquid-glass">
          {[
            { id: 'cover', label: 'Nhạc', icon: Disc3 },
            { id: 'lyrics', label: 'Lời', icon: Mic2 },
            { id: 'queue', label: 'Hàng đợi', icon: ListMusic },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = fullScreenTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setFullScreenTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                  active ? 'liquid-pill-active' : 'text-[#9CA1B4] hover:text-white border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button onClick={() => toggleFavorite(currentTrack)} className="p-2.5 rounded-full liquid-btn-ghost">
          <Heart className={`w-5 h-5 ${isFav ? 'fill-[#A78BFA] text-[#A78BFA]' : 'text-white'}`} />
        </button>
      </div>

      {playerError && (
        <div className="relative z-10 mx-auto max-w-xl px-4 py-2 rounded-2xl bg-red-500/15 border border-red-400/25 text-xs text-red-200 text-center backdrop-blur-md">
          {playerError}
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 overflow-y-auto px-6 py-4 flex flex-col items-center justify-center">
        {fullScreenTab === 'cover' && (
          <div className="w-full max-w-sm flex flex-col items-center">
            <div className="relative p-2 rounded-[32px] liquid-glass">
              <img
                src={currentTrack.thumbnail}
                alt={currentTrack.title}
                className={`w-68 h-68 sm:w-80 sm:h-80 rounded-[26px] object-cover shadow-[0_24px_60px_rgba(0,0,0,0.65)] transition-transform duration-500 ${
                  isPlaying ? 'scale-100' : 'scale-[0.96] opacity-90'
                }`}
              />
            </div>
            <div className="mt-7 text-center w-full px-2">
              <h2 className="text-2xl font-extrabold tracking-tight text-white truncate">{currentTrack.title}</h2>
              <p className="text-sm text-[#A2A7BC] mt-1.5 truncate">{currentTrack.artist}</p>
            </div>
          </div>
        )}

        {fullScreenTab === 'lyrics' && (
          <div className="w-full max-w-2xl h-full overflow-y-auto no-scrollbar py-8 space-y-5 text-center">
            {lyricsLoading && (
              <div className="space-y-3 py-12">
                <div className="h-5 w-48 mx-auto rounded-full bg-white/[0.08] animate-pulse" />
                <div className="h-5 w-64 mx-auto rounded-full bg-white/[0.06] animate-pulse" />
                <div className="h-5 w-52 mx-auto rounded-full bg-white/[0.05] animate-pulse" />
                <p className="text-[#8E93A8] text-xs pt-2">Đang tìm lời bài hát (LRCLIB & YouTube Music)...</p>
              </div>
            )}

            {!lyricsLoading && parsedLyrics.length > 0 && (
              <>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full liquid-glass text-[11px] uppercase tracking-wider text-[#C4B5FD]">
                  <span>Lời đồng bộ • {lyricsData?.source}</span>
                </div>
                <div className="space-y-4 py-4">
                  {parsedLyrics.map((line, i) => {
                    const isActive = i === activeLineIndex;
                    const isNear = Math.abs(i - activeLineIndex) <= 1;
                    return (
                      <button
                        key={`${line.time}-${i}`}
                        ref={isActive ? activeLineRef : null}
                        onClick={() => seekTo(line.time)}
                        className={`block w-full text-center px-3 transition-all duration-300 ${
                          isActive
                            ? 'text-white text-xl sm:text-2xl font-bold scale-[1.03] drop-shadow-[0_0_16px_rgba(167,139,250,0.45)]'
                            : isNear
                            ? 'text-white/55 text-base sm:text-lg hover:text-white/85'
                            : 'text-white/30 text-base sm:text-lg blur-[0.4px] hover:blur-0 hover:text-white/75'
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {!lyricsLoading && parsedLyrics.length === 0 && lyricsData?.plainLyrics && (
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full liquid-glass text-[11px] uppercase tracking-wider text-[#93C5FD]">
                  <span>Lời bài hát • {lyricsData?.source}</span>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-base sm:text-lg text-white/85 leading-relaxed max-w-xl mx-auto">
                  {lyricsData.plainLyrics}
                </pre>
              </div>
            )}

            {!lyricsLoading && !lyricsData?.found && (
              <div className="py-12 space-y-4">
                <p className="text-[#8E93A8] text-sm">
                  Chưa có lời cho bài hát này (nhạc không lời, bản remix DJ hoặc chưa có trên kho lời).
                </p>
                <button
                  onClick={() => loadLyrics(currentTrack)}
                  className="px-4 py-2 rounded-full liquid-btn-ghost text-xs font-medium inline-flex items-center gap-2"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Thử tìm lại lời
                </button>
              </div>
            )}
          </div>
        )}

        {fullScreenTab === 'queue' && (
          <div className="w-full max-w-xl h-full overflow-y-auto space-y-2 pr-1">
            <div className="text-xs uppercase tracking-wider text-[#8E93A8] mb-3 px-1">
              Hàng đợi phát ({queue.length} bài)
            </div>
            {queue.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                onClick={() => playTrack(item, queue, true)}
                className={`flex items-center gap-3 p-2.5 rounded-2xl cursor-pointer transition-all ${
                  idx === currentIndex
                    ? 'liquid-pill-active'
                    : 'liquid-glass hover:border-white/20'
                }`}
              >
                <img src={item.thumbnail} alt={item.title} className="w-10 h-10 rounded-xl object-cover border border-white/10" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate text-white">{item.title}</div>
                  <div className="text-xs text-[#9CA1B4] truncate">{item.artist}</div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFromQueue(idx);
                  }}
                  className="p-2 rounded-xl text-[#8E93A8] hover:text-red-400 hover:bg-white/[0.06]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Controls Footer */}
      <div className="relative z-10 px-6 pb-8 pt-3 max-w-xl w-full mx-auto">
        <div className="p-5 rounded-3xl liquid-bar">
          <div className="flex items-center gap-3 text-xs text-[#9498AC] tabular-nums">
            <span className="w-10 text-right">{formatTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={currentTime}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="flex-1 liquid-range"
              style={{
                background: `linear-gradient(to right, #A78BFA 0%, #60A5FA ${pct}%, rgba(255,255,255,0.14) ${pct}%)`,
              }}
            />
            <span className="w-10">{formatTime(duration)}</span>
          </div>

          <div className="mt-5 flex items-center justify-between px-1">
            <button
              onClick={toggleShuffle}
              className={`p-2 rounded-xl transition-colors ${
                shuffle ? 'text-[#C4B5FD] bg-violet-500/15' : 'text-[#8E93A8] hover:text-white'
              }`}
            >
              <Shuffle className="w-5 h-5" />
            </button>
            <button onClick={prevTrack} className="p-2 text-white hover:scale-105 active:scale-95 transition-transform">
              <SkipBack className="w-7 h-7 fill-current" />
            </button>
            <button
              onClick={togglePlay}
              className="w-16 h-16 rounded-full bg-white text-[#06070B] flex items-center justify-center shadow-[0_12px_30px_rgba(255,255,255,0.22)] hover:scale-105 active:scale-95 transition-transform"
            >
              {isPlaying ? <Pause className="w-7 h-7 fill-current" /> : <Play className="w-7 h-7 fill-current ml-1" />}
            </button>
            <button onClick={nextTrack} className="p-2 text-white hover:scale-105 active:scale-95 transition-transform">
              <SkipForward className="w-7 h-7 fill-current" />
            </button>
            <button
              onClick={cycleRepeat}
              className={`p-2 rounded-xl relative transition-colors ${
                repeat !== 'off' ? 'text-[#C4B5FD] bg-violet-500/15' : 'text-[#8E93A8] hover:text-white'
              }`}
            >
              <Repeat className="w-5 h-5" />
              {repeat === 'one' && <span className="text-[10px] font-bold absolute top-0.5 right-0.5">1</span>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
