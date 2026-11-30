import React from 'react';
import { Heart, ListPlus, Play, MoreHorizontal, Timer } from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { formatTime } from '../utils/format';
import HdImage from './HdImage';

function TrackRow({ track, index, list, onAddToPlaylist, openFullScreenOnPlay = false }) {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const openSleepTimerModal = usePlayerStore((s) => s.openSleepTimerModal);

  const isFav = useLibraryStore((s) => s.favorites.some((f) => f.id === track.id));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const isActive = currentTrack?.id === track.id;

  const handlePlay = () => {
    if (isActive) togglePlay();
    else playTrack(track, list, openFullScreenOnPlay);
  };

  return (
    <div
      onClick={handlePlay}
      className={`group flex items-center gap-3 p-2.5 rounded-2xl cursor-pointer transition-all duration-200 ${
        isActive
          ? 'bg-gradient-to-r from-violet-500/18 via-indigo-500/10 to-transparent border border-violet-400/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
          : 'hover:bg-white/[0.045] border border-transparent hover:border-white/[0.07]'
      }`}
    >
      <div className="w-6 text-center text-xs text-[#7E8296] hidden sm:flex items-center justify-center">
        {isActive && isPlaying ? (
          <div className="flex items-end gap-[2px] h-3.5">
            <span className="eq-bar h-3.5" />
            <span className="eq-bar h-3.5" />
            <span className="eq-bar h-3.5" />
          </div>
        ) : (
          <>
            <span className="group-hover:hidden">{index + 1}</span>
            <Play className="w-3.5 h-3.5 text-white hidden group-hover:block fill-current" />
          </>
        )}
      </div>

      <div className="w-11 h-11 rounded-xl overflow-hidden bg-black/40 border border-white/[0.08] flex-shrink-0 shadow-md">
        <HdImage
          src={track.thumbnail || 'https://placehold.co/96x96/10121B/A78BFA?text=%E2%99%AA'}
          videoId={track.videoId}
          alt={track.title}
          loading="lazy"
          className="w-full h-full object-cover"
        />
      </div>

      <div className="min-w-0 flex-1">
        <div className={`text-sm font-medium truncate ${isActive ? 'text-[#C4B5FD]' : 'text-[#F4F5F8]'}`}>
          {track.title}
        </div>
        <div className="text-xs text-[#8E93A8] truncate">{track.artist}</div>
      </div>

      <div className="hidden md:block text-xs text-[#7E8296] tabular-nums w-12 text-right">
        {track.duration || (track.durationSeconds ? formatTime(track.durationSeconds) : '')}
      </div>

      <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
        <button
          onClick={() => openSleepTimerModal(track)}
          className="p-2 rounded-xl hover:bg-white/[0.08] text-[#8E93A8] hover:text-[#C4B5FD] transition-colors"
          title="Hẹn giờ tắt tùy chọn cho bài hát này"
        >
          <Timer className="w-4 h-4" />
        </button>
        <button
          onClick={() => toggleFavorite(track)}
          className="p-2 rounded-xl hover:bg-white/[0.08] text-[#8E93A8] hover:text-white transition-colors"
          title="Yêu thích"
        >
          <Heart className={`w-4 h-4 transition-transform active:scale-90 ${isFav ? 'fill-[#A78BFA] text-[#A78BFA]' : ''}`} />
        </button>
        <button
          onClick={() => addToQueue(track)}
          className="p-2 rounded-xl hover:bg-white/[0.08] text-[#8E93A8] hover:text-white transition-colors hidden sm:inline-flex"
          title="Thêm vào hàng đợi"
        >
          <ListPlus className="w-4 h-4" />
        </button>
        {onAddToPlaylist && (
          <button
            onClick={() => onAddToPlaylist(track)}
            className="p-2 rounded-xl hover:bg-white/[0.08] text-[#8E93A8] hover:text-white transition-colors"
            title="Thêm vào Playlist"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

export default React.memo(TrackRow);
