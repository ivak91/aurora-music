import React, { useEffect, useMemo, useRef, useState } from 'react';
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

  useEffect(() => {
    if (!currentTrack?.id) return;
    let cancelled = false;
    setLyricsLoading(true);
    setLyricsData(null);
    musicProvider.getLyrics(currentTrack).then((res) => {
      if (!cancelled) {
        setLyricsData(res);
        setLyricsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id]);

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

  return (
    <div className="fixed inset-0 z-50 bg-[#050508] flex flex-col overflow-hidden">
      {/* Blurred album art background */}
      <div
        className="absolute inset-0 opacity-20 blur-3xl scale-125 pointer-events-none"
        style={{
          backgroundImage: currentTrack.thumbnail ? `url(${currentTrack.thumbnail})` : undefined,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      />
      {/* Extra glass overlay */}
      <div className="absolute inset-0 bg-[#050508]/40 backdrop-blur-sm pointer-events-none" />

      {/* Header */}
      <div className="relative z-10 flex items-center justify-between px-5 pt-5 pb-3">
        <button
          onClick={() => setFullScreen(false)}
          className="p-2 rounded-full btn-glass text-white"
        >
          <ChevronDown className="w-6 h-6" />
        </button>

        <div className="flex items-center gap-1 glass-panel p-1 rounded-full">
          {[
            { id: 'cover', label: 'Nhạc', icon: Disc3 },
            { id: 'lyrics', label: 'Lời', icon: Mic2 },
            { id: 'queue', label: 'Hàng đợi', icon: ListMusic },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setFullScreenTab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200 ${
                  fullScreenTab === tab.id ? 'pill-active' : 'text-white/80 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button onClick={() => toggleFavorite(currentTrack)} className="p-2 rounded-full btn-glass">
          <Heart className={`w-5 h-5 ${isFav ? 'fill-[#A78BFA] text-[#A78BFA]' : 'text-white'}`} />
        </button>
      </div>

      {playerError && (
        <div className="relative z-10 mx-auto max-w-xl px-4 py-2 rounded-xl glass-panel border-red-400/30 text-xs text-red-200 text-center">
          {playerError}
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 overflow-y-auto px-6 py-4 flex flex-col items-center justify-center">
        {fullScreenTab === 'cover' && (
          <div className="w-full max-w-sm flex flex-col items-center">
            <img
              src={currentTrack.thumbnail}
              alt={currentTrack.title}
              className="w-72 h-72 sm:w-80 sm:h-80 rounded-3xl object-cover shadow-[0_20px_60px_rgba(0,0,0,0.6)] border border-white/10"
            />
            <div className="mt-6 text-center w-full">
              <h2 className="text-2xl font-bold truncate">{currentTrack.title}</h2>
              <p className="text-sm text-[#A1A1AA] mt-1 truncate">{currentTrack.artist}</p>
            </div>
          </div>
        )}

        {fullScreenTab === 'lyrics' && (
          <div className="w-full max-w-2xl h-full overflow-y-auto no-scrollbar py-6 space-y-4 text-center">
            {lyricsLoading && <p className="text-[#A1A1AA] text-sm">Đang tìm lời bài hát...</p>}
            {!lyricsLoading && parsedLyrics.length > 0 && (
              <>
                <div className="text-[11px] uppercase tracking-wider text-[#A78BFA]">
                  Lời đồng bộ • {lyricsData?.source} (Chạm vào dòng để tua)
                </div>
                {parsedLyrics.map((line, i) => (
                  <button
                    key={`${line.time}-${i}`}
                    ref={i === activeLineIndex ? activeLineRef : null}
                    onClick={() => seekTo(line.time)}
                    className={`block w-full text-center transition-all duration-200 ${
                      i === activeLineIndex
                        ? 'text-white text-xl sm:text-2xl font-bold scale-105'
                        : 'text-white/40 text-base sm:text-lg hover:text-white/75'
                    }`}
                  >
                    {line.text}
                  </button>
                ))}
              </>
            )}
            {!lyricsLoading && parsedLyrics.length === 0 && lyricsData?.plainLyrics && (
              <div className="space-y-3">
                <div className="text-[11px] uppercase tracking-wider text-[#60A5FA]">
                  Lời tĩnh (chưa có timestamp) • {lyricsData?.source}
                </div>
                <pre className="whitespace-pre-wrap font-sans text-base text-white/85 leading-relaxed">
                  {lyricsData.plainLyrics}
                </pre>
              </div>
            )}
            {!lyricsLoading && !lyricsData?.found && (
              <p className="text-[#A1A1AA] text-sm">Chưa tìm thấy lời cho bài hát này.</p>
            )}
          </div>
        )}

        {fullScreenTab === 'queue' && (
          <div className="w-full max-w-xl h-full overflow-y-auto space-y-2">
            <div className="text-xs uppercase tracking-wider text-[#A1A1AA] mb-2">
              Hàng đợi phát ({queue.length} bài)
            </div>
            {queue.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                onClick={() => playTrack(item, queue, true)}
                className={`flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-all duration-200 ${
                  idx === currentIndex ? 'glass-panel border-[#A78BFA]/40' : 'bg-white/[0.03] hover:bg-white/[0.07]'
                }`}
              >
                <img src={item.thumbnail} alt={item.title} className="w-10 h-10 rounded-lg object-cover" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{item.title}</div>
                  <div className="text-xs text-[#A1A1AA] truncate">{item.artist}</div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFromQueue(idx);
                  }}
                  className="p-2 text-[#A1A1AA] hover:text-red-400 transition-colors"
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
        <div className="flex items-center gap-3 text-xs text-[#A1A1AA]">
          <span className="w-10 text-right">{formatTime(currentTime)}</span>
          <input
            type="range"
            min={0}
            max={duration || 100}
            value={currentTime}
            onChange={(e) => seekTo(Number(e.target.value))}
            className="flex-1 h-1.5 cursor-pointer"
          />
          <span className="w-10">{formatTime(duration)}</span>
        </div>

        <div className="mt-5 flex items-center justify-between">
          <button
            onClick={toggleShuffle}
            className={`p-2 transition-colors ${shuffle ? 'text-[#A78BFA]' : 'text-[#A1A1AA] hover:text-white'}`}
          >
            <Shuffle className="w-5 h-5" />
          </button>
          <button onClick={prevTrack} className="p-2 text-white hover:scale-105 transition-transform">
            <SkipBack className="w-7 h-7 fill-current" />
          </button>
          <button
            onClick={togglePlay}
            className="w-16 h-16 rounded-full bg-white text-[#09090D] flex items-center justify-center shadow-[0_0_30px_rgba(255,255,255,0.2)] hover:scale-105 transition-transform"
          >
            {isPlaying ? <Pause className="w-7 h-7 fill-current" /> : <Play className="w-7 h-7 fill-current ml-1" />}
          </button>
          <button onClick={nextTrack} className="p-2 text-white hover:scale-105 transition-transform">
            <SkipForward className="w-7 h-7 fill-current" />
          </button>
          <button
            onClick={cycleRepeat}
            className={`p-2 relative transition-colors ${repeat !== 'off' ? 'text-[#A78BFA]' : 'text-[#A1A1AA] hover:text-white'}`}
          >
            <Repeat className="w-5 h-5" />
            {repeat === 'one' && <span className="text-[10px] font-bold absolute top-0 right-0">1</span>}
          </button>
        </div>
      </div>
    </div>
  );
}
