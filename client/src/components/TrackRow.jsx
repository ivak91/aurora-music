import React from 'react';
import { Heart, ListPlus, Play, Pause, MoreHorizontal } from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { formatTime } from '../utils/format';

export default function TrackRow({ track, index, list, onAddToPlaylist, openFullScreenOnPlay = false }) {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const addToQueue = usePlayerStore((s) => s.addToQueue);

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
      className={`group flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-all duration-200 ${
        isActive
          ? 'glass-panel border-[#A78BFA]/30 shadow-[0_0_20px_rgba(167,139,250,0.1)]'
          : 'hover:bg-white/[0.04] border border-transparent'
      }`}
    >
      <div className="w-6 text-center text-xs text-[#A1A1AA] hidden sm:block">
        {isActive && isPlaying ? (
          <Pause className="w-4 h-4 text-[#A78BFA] mx-auto" />
        ) : (
          <span className="group-hover:hidden">{index + 1}</span>
        )}
        {!(isActive && isPlaying) && (
          <Play className="w-4 h-4 text-white mx-auto hidden group-hover:block fill-current" />
        )}
      </div>

      <img
        src={track.thumbnail || 'https://placehold.co/96x96/15151D/A78BFA?text=♪'}
        alt={track.title}
        loading="lazy"
        className="w-11 h-11 rounded-lg object-cover bg-white/5 flex-shrink-0"
      />

      <div className="min-w-0 flex-1">
        <div className={`text-sm font-medium truncate ${isActive ? 'text-[#A78BFA]' : 'text-white'}`}>
          {track.title}
        </div>
        <div className="text-xs text-[#A1A1AA] truncate">{track.artist}</div>
      </div>

      <div className="hidden md:block text-xs text-[#A1A1AA] w-12 text-right">
        {track.duration || (track.durationSeconds ? formatTime(track.durationSeconds) : '')}
      </div>

      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <button
          onClick={() => toggleFavorite(track)}
          className="p-2 rounded-lg hover:bg-white/[0.08] text-[#A1A1AA] hover:text-white transition-colors"
          title="Yêu thích"
        >
          <Heart className={`w-4 h-4 ${isFav ? 'fill-[#A78BFA] text-[#A78BFA]' : ''}`} />
        </button>
        <button
          onClick={() => addToQueue(track)}
          className="p-2 rounded-lg hover:bg-white/[0.08] text-[#A1A1AA] hover:text-white hidden sm:inline-flex transition-colors"
          title="Thêm vào hàng đợi"
        >
          <ListPlus className="w-4 h-4" />
        </button>
        {onAddToPlaylist && (
          <button
            onClick={() => onAddToPlaylist(track)}
            className="p-2 rounded-lg hover:bg-white/[0.08] text-[#A1A1AA] hover:text-white transition-colors"
            title="Thêm vào Playlist"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
