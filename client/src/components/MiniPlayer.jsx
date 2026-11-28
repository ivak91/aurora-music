import React from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  Volume2,
  VolumeX,
  Maximize2,
  ListMusic,
  Mic2,
  Repeat,
  Shuffle,
} from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useProgressStore } from '../stores/useProgressStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { formatTime } from '../utils/format';

export default function MiniPlayer() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const setFullScreen = usePlayerStore((s) => s.setFullScreen);
  const seekTo = usePlayerStore((s) => s.seekTo);

  const currentTime = useProgressStore((s) => s.currentTime);
  const duration = useProgressStore((s) => s.duration);

  const isFav = useLibraryStore((s) => currentTrack && s.favorites.some((f) => f.id === currentTrack.id));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  if (!currentTrack) return null;

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <>
      {/* Mobile Floating Mini Player */}
      <div
        onClick={() => setFullScreen(true, 'cover')}
        className="lg:hidden fixed bottom-[70px] left-3 right-3 z-40 glass-panel rounded-2xl p-2.5 shadow-2xl cursor-pointer"
      >
        <div className="flex items-center gap-3">
          <img
            src={currentTrack.thumbnail}
            alt={currentTrack.title}
            className="w-11 h-11 rounded-xl object-cover flex-shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold truncate text-white">{currentTrack.title}</div>
            <div className="text-xs text-[#A1A1AA] truncate">{currentTrack.artist}</div>
          </div>
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => toggleFavorite(currentTrack)} className="p-2 text-[#A1A1AA]">
              <Heart className={`w-5 h-5 ${isFav ? 'fill-[#A78BFA] text-[#A78BFA]' : ''}`} />
            </button>
            <button
              onClick={togglePlay}
              className="w-10 h-10 rounded-full bg-[#A78BFA] text-[#09090D] flex items-center justify-center"
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>
          </div>
        </div>
        <div className="mt-2 h-1 w-full bg-white/10 rounded-full overflow-hidden">
          <div className="h-full bg-gradient-to-r from-[#A78BFA] to-[#60A5FA]" style={{ width: `${pct}%` }} />
        </div>
      </div>

      {/* Desktop Bottom Player */}
      <div className="hidden lg:flex fixed bottom-0 left-0 right-0 h-20 z-40 glass-panel px-6 items-center justify-between gap-6">
        <div
          onClick={() => setFullScreen(true, 'cover')}
          className="flex items-center gap-3 w-72 min-w-0 cursor-pointer group"
        >
          <img
            src={currentTrack.thumbnail}
            alt={currentTrack.title}
            className="w-12 h-12 rounded-xl object-cover flex-shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold truncate group-hover:text-[#A78BFA] transition-colors">
              {currentTrack.title}
            </div>
            <div className="text-xs text-[#A1A1AA] truncate">{currentTrack.artist}</div>
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleFavorite(currentTrack);
            }}
            className="p-1.5 text-[#A1A1AA] hover:text-white"
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-[#A78BFA] text-[#A78BFA]' : ''}`} />
          </button>
        </div>

        <div className="flex-1 max-w-xl flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-4">
            <button
              onClick={toggleShuffle}
              className={`p-1.5 transition-colors ${shuffle ? 'text-[#A78BFA]' : 'text-[#A1A1AA] hover:text-white'}`}
            >
              <Shuffle className="w-4 h-4" />
            </button>
            <button onClick={prevTrack} className="p-1.5 text-[#A1A1AA] hover:text-white">
              <SkipBack className="w-5 h-5 fill-current" />
            </button>
            <button
              onClick={togglePlay}
              className="w-10 h-10 rounded-full bg-white text-[#09090D] hover:scale-105 transition-transform flex items-center justify-center"
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>
            <button onClick={nextTrack} className="p-1.5 text-[#A1A1AA] hover:text-white">
              <SkipForward className="w-5 h-5 fill-current" />
            </button>
            <button
              onClick={cycleRepeat}
              className={`p-1.5 transition-colors relative ${
                repeat !== 'off' ? 'text-[#A78BFA]' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Repeat className="w-4 h-4" />
              {repeat === 'one' && <span className="text-[9px] font-bold absolute -top-0.5 -right-0.5">1</span>}
            </button>
          </div>
          <div className="w-full flex items-center gap-2 text-[11px] text-[#A1A1AA]">
            <span className="w-10 text-right">{formatTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={currentTime}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="flex-1 accent-[#A78BFA] h-1 cursor-pointer"
            />
            <span className="w-10">{formatTime(duration)}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 w-64 justify-end">
          <button
            onClick={() => setFullScreen(true, 'lyrics')}
            className="p-2 rounded-lg text-[#A1A1AA] hover:text-white hover:bg-white/10"
            title="Lời bài hát"
          >
            <Mic2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => setFullScreen(true, 'queue')}
            className="p-2 rounded-lg text-[#A1A1AA] hover:text-white hover:bg-white/10"
            title="Hàng đợi"
          >
            <ListMusic className="w-4 h-4" />
          </button>
          <button onClick={toggleMute} className="p-2 text-[#A1A1AA] hover:text-white">
            {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={isMuted ? 0 : volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="w-20 accent-[#A78BFA] h-1 cursor-pointer"
          />
          <button
            onClick={() => setFullScreen(true, 'cover')}
            className="p-2 rounded-lg text-[#A1A1AA] hover:text-white hover:bg-white/10"
            title="Mở rộng"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
}
