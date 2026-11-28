// client/src/components/PlaylistToolbar.jsx
import React, { useState, useMemo } from 'react';
import { Search, Edit3, Check, X, Sparkles } from 'lucide-react';

export function PlaylistToolbar({
  playlist,
  searchQuery,
  onSearchChange,
  onRenamePlaylist,
  onRemoveDuplicates,
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState(playlist.name);

  const duplicateCount = useMemo(() => {
    const seen = new Set();
    let dupes = 0;
    for (const track of playlist.tracks || []) {
      const key = track.videoId || track.id;
      if (seen.has(key)) dupes++;
      else seen.add(key);
    }
    return dupes;
  }, [playlist.tracks]);

  const handleSaveName = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== playlist.name) {
      onRenamePlaylist(playlist.id, trimmed);
    }
    setIsEditing(false);
  };

  return (
    <div className="flex flex-col gap-3 p-4 rounded-2xl bg-[#12121A]/80 border border-white/10 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {isEditing ? (
          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <input
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveName();
                if (e.key === 'Escape') {
                  setDraftName(playlist.name);
                  setIsEditing(false);
                }
              }}
              className="flex-1 px-3 py-1.5 rounded-lg bg-black/50 border border-[#A78BFA]/60 text-white text-sm outline-none"
            />
            <button
              onClick={handleSaveName}
              className="p-1.5 rounded-lg bg-[#A78BFA]/20 text-[#A78BFA] hover:bg-[#A78BFA]/30"
              title="Lưu tên mới"
            >
              <Check size={16} />
            </button>
            <button
              onClick={() => {
                setDraftName(playlist.name);
                setIsEditing(false);
              }}
              className="p-1.5 rounded-lg bg-white/5 text-white/60 hover:text-white"
              title="Hủy"
            >
              <X size={16} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-white">{playlist.name}</h2>
            <button
              onClick={() => {
                setDraftName(playlist.name);
                setIsEditing(true);
              }}
              className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition"
              title="Đổi tên playlist"
            >
              <Edit3 size={15} />
            </button>
          </div>
        )}

        <button
          onClick={() => onRemoveDuplicates(playlist.id)}
          disabled={duplicateCount === 0}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition border ${
            duplicateCount > 0
              ? 'bg-amber-500/15 border-amber-400/30 text-amber-300 hover:bg-amber-500/25 cursor-pointer'
              : 'bg-white/5 border-white/5 text-white/30 cursor-not-allowed'
          }`}
        >
          <Sparkles size={14} />
          {duplicateCount > 0 ? `Lọc ${duplicateCount} bài trùng` : 'Không có bài trùng'}
        </button>
      </div>

      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={`Tìm trong ${playlist.tracks?.length || 0} bài hát...`}
          className="w-full pl-9 pr-8 py-2 rounded-xl bg-black/40 border border-white/10 text-sm text-white placeholder-white/35 focus:border-[#A78BFA]/60 outline-none"
        />
        {searchQuery && (
          <button
            onClick={() => onSearchChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
