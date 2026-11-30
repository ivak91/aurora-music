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
  Leaf,
} from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useProgressStore } from '../stores/useProgressStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { formatTime } from '../utils/format';
import HdImage from './HdImage';

const MobileMiniProgress = React.memo(function MobileMiniProgress() {
  const currentTime = useProgressStore((s) => s.currentTime);
  const duration = useProgressStore((s) => s.duration);
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="mt-1.5 h-[2px] w-full bg-white/10 rounded-full overflow-hidden">
      <div
        className="h-full bg-gradient-to-r from-[#8B5CF6] via-[#6366F1] to-[#60A5FA] transition-[width] duration-300"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
});

const DesktopMiniProgress = React.memo(function DesktopMiniProgress({ seekTo }) {
  const currentTime = useProgressStore((s) => s.currentTime);
  const duration = useProgressStore((s) => s.duration);
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="w-full flex items-center gap-2.5 text-[11px] text-[#8E93A8] tabular-nums">
      <span className="w-9 text-right">{formatTime(currentTime)}</span>
      <input
        type="range"
        min={0}
        max={duration || 100}
        value={currentTime}
        onChange={(e) => seekTo(Number(e.target.value))}
        className="flex-1 liquid-range"
        style={{
          background: `linear-gradient(to right, #A78BFA 0%, #60A5FA ${pct}%, rgba(255,255,255,0.12) ${pct}%)`,
        }}
      />
      <span className="w-9">{formatTime(duration)}</span>
    </div>
  );
});

export default function MiniPlayer() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const cyclePlaybackRate = usePlayerStore((s) => s.cyclePlaybackRate);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const setFullScreen = usePlayerStore((s) => s.setFullScreen);
  const setAfkMode = usePlayerStore((s) => s.setAfkMode);
  const seekTo = usePlayerStore((s) => s.seekTo);

  const isFav = useLibraryStore((s) => currentTrack && s.favorites.some((f) => f.id === currentTrack.id));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  if (!currentTrack) return null;

  return (
    <>
      {/* Mobile Minimalist Docked Mini Player (iOS & Android) */}
      <div
        onClick={() => setFullScreen(true, 'cover')}
        className="lg:hidden fixed left-2.5 right-2.5 z-40 liquid-bar rounded-2xl px-2.5 pt-2 pb-1.5 cursor-pointer active:scale-[0.99] transition-transform select-none mobile-mini-offset"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl overflow-hidden flex-shrink-0 border border-white/10 bg-black/40">
            <HdImage src={currentTrack.thumbnail} videoId={currentTrack.videoId} alt={currentTrack.title} className="w-full h-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold truncate text-white leading-tight">{currentTrack.title}</div>
            <div className="text-[11px] text-[#9498AC] truncate mt-0.5">{currentTrack.artist}</div>
          </div>
          <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => toggleFavorite(currentTrack)}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#9498AC] active:bg-white/10"
              aria-label="Yêu thích"
            >
              <Heart className={`w-4 h-4 ${isFav ? 'fill-[#A78BFA] text-[#A78BFA]' : ''}`} />
            </button>
            <button
              onClick={togglePlay}
              className="w-9 h-9 rounded-full liquid-btn-primary flex items-center justify-center"
              aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>
          </div>
        </div>
        <MobileMiniProgress />
      </div>

      {/* Desktop Floating Liquid Glass Bottom Player */}
      <div className="hidden lg:flex fixed bottom-3 left-[268px] right-4 h-[78px] z-40 liquid-bar rounded-3xl px-5 items-center justify-between gap-6">
        <div
          onClick={() => setFullScreen(true, 'cover')}
          className="flex items-center gap-3 w-72 min-w-0 cursor-pointer group"
        >
          <div className="relative flex-shrink-0">
            <div className="w-12 h-12 rounded-xl overflow-hidden border border-white/10 shadow-lg bg-black/40">
              <HdImage
                src={currentTrack.thumbnail}
                videoId={currentTrack.videoId}
                alt={currentTrack.title}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold truncate text-white group-hover:text-[#C4B5FD] transition-colors">
              {currentTrack.title}
            </div>
            <div className="text-xs text-[#8E93A8] truncate">{currentTrack.artist}</div>
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleFavorite(currentTrack);
            }}
            className="p-1.5 rounded-xl text-[#8E93A8] hover:text-white hover:bg-white/[0.07] transition-colors"
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-[#A78BFA] text-[#A78BFA]' : ''}`} />
          </button>
        </div>

        <div className="flex-1 max-w-xl flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-4">
            <button
              onClick={toggleShuffle}
              className={`p-1.5 rounded-lg transition-colors ${
                shuffle ? 'text-[#C4B5FD] bg-violet-500/15' : 'text-[#8E93A8] hover:text-white'
              }`}
              title="Trộn bài"
            >
              <Shuffle className="w-4 h-4" />
            </button>
            <button onClick={prevTrack} className="p-1.5 text-[#C6C9D6] hover:text-white active:scale-90 transition-all">
              <SkipBack className="w-5 h-5 fill-current" />
            </button>
            <button
              onClick={togglePlay}
              className="w-10 h-10 rounded-full bg-white text-[#07080D] hover:scale-105 active:scale-95 transition-transform flex items-center justify-center shadow-[0_6px_18px_rgba(255,255,255,0.2)]"
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>
            <button onClick={() => nextTrack(false)} className="p-1.5 text-[#C6C9D6] hover:text-white active:scale-90 transition-all">
              <SkipForward className="w-5 h-5 fill-current" />
            </button>
            <button
              onClick={cycleRepeat}
              className={`p-1.5 rounded-lg transition-colors relative ${
                repeat !== 'off' ? 'text-[#C4B5FD] bg-violet-500/15' : 'text-[#8E93A8] hover:text-white'
              }`}
              title="Lặp lại"
            >
              <Repeat className="w-4 h-4" />
              {repeat === 'one' && <span className="text-[9px] font-bold absolute -top-0.5 -right-0.5">1</span>}
            </button>
          </div>
          <DesktopMiniProgress seekTo={seekTo} />
        </div>

        <div className="flex items-center gap-1.5 w-72 justify-end">
          <button
            onClick={cyclePlaybackRate}
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              playbackRate !== 1
                ? 'bg-violet-500/25 text-[#C4B5FD]'
                : 'text-[#8E93A8] hover:text-white hover:bg-white/[0.08]'
            }`}
            title="Tốc độ phát (0.75x - 2x)"
          >
            {playbackRate}x
          </button>
          <button
            onClick={() => setAfkMode(true)}
            className="p-2 rounded-xl text-emerald-300 hover:text-emerald-200 hover:bg-emerald-500/15 transition-colors"
            title="Chế độ Treo máy siêu nhẹ (Alt + M)"
          >
            <Leaf className="w-4 h-4" />
          </button>
          <button
            onClick={() => setFullScreen(true, 'lyrics')}
            className="p-2 rounded-xl text-[#8E93A8] hover:text-white hover:bg-white/[0.08] transition-colors"
            title="Lời bài hát"
          >
            <Mic2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => setFullScreen(true, 'queue')}
            className="p-2 rounded-xl text-[#8E93A8] hover:text-white hover:bg-white/[0.08] transition-colors"
            title="Hàng đợi"
          >
            <ListMusic className="w-4 h-4" />
          </button>
          <button onClick={toggleMute} className="p-2 rounded-xl text-[#8E93A8] hover:text-white hover:bg-white/[0.08]">
            {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={isMuted ? 0 : volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="w-20 liquid-range"
            style={{
              background: `linear-gradient(to right, #A78BFA 0%, #60A5FA ${isMuted ? 0 : volume}%, rgba(255,255,255,0.12) ${
                isMuted ? 0 : volume
              }%)`,
            }}
          />
          <button
            onClick={() => setFullScreen(true, 'cover')}
            className="p-2 rounded-xl text-[#8E93A8] hover:text-white hover:bg-white/[0.08] transition-colors"
            title="Mở rộng"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
}
