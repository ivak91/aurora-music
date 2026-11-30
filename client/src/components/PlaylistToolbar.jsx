import React, { useEffect, useState, useMemo } from 'react';
import { Search, Edit3, Check, X, CopyMinus } from 'lucide-react';

export function PlaylistToolbar({
  playlist,
  tracks = [],
  searchQuery,
  onSearchChange,
  onRenamePlaylist,
  onRemoveDuplicates,
  canManage = true,
  filteredCount = null,
}) {
  const currentTitle = playlist?.title || playlist?.name || 'Playlist';
  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState(currentTitle);

  useEffect(() => {
    setDraftName(currentTitle);
    setIsEditing(false);
  }, [playlist?.id, currentTitle]);

  const duplicateCount = useMemo(() => {
    const seen = new Set();
    let dupes = 0;
    for (const track of tracks || []) {
      const key = track.videoId || track.id || `${track.title}::${track.artist}`;
      if (seen.has(key)) dupes += 1;
      else seen.add(key);
    }
    return dupes;
  }, [tracks]);

  const handleSaveName = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== currentTitle && onRenamePlaylist) {
      onRenamePlaylist(playlist.id, trimmed);
    }
    setIsEditing(false);
  };

  return (
    <div className="flex flex-col gap-3 p-4 rounded-3xl liquid-glass">
      {canManage && (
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
                    setDraftName(currentTitle);
                    setIsEditing(false);
                  }
                }}
                placeholder="Nhập tên playlist mới..."
                className="flex-1 px-3.5 py-2 rounded-xl liquid-input text-sm"
              />
              <button
                type="button"
                onClick={handleSaveName}
                className="p-2 rounded-xl bg-violet-500/20 text-[#C4B5FD] hover:bg-violet-500/30 border border-violet-400/30"
                title="Lưu tên mới"
              >
                <Check className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftName(currentTitle);
                  setIsEditing(false);
                }}
                className="p-2 rounded-xl liquid-btn-ghost"
                title="Hủy"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftName(currentTitle);
                setIsEditing(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl liquid-btn-ghost text-xs font-medium"
              title="Đổi tên playlist"
            >
              <Edit3 className="w-3.5 h-3.5 text-[#C4B5FD]" />
              <span>Đổi tên playlist</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onRemoveDuplicates?.(playlist.id)}
            disabled={duplicateCount === 0}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition border ${
              duplicateCount > 0
                ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25 cursor-pointer'
                : 'bg-white/[0.04] border-white/[0.08] text-[#7E8296] cursor-not-allowed'
            }`}
          >
            <CopyMinus className="w-3.5 h-3.5" />
            <span>{duplicateCount > 0 ? `Lọc xóa ${duplicateCount} bài trùng` : 'Không có bài trùng'}</span>
          </button>
        </div>
      )}

      {/* Thanh tìm kiếm bài hát ngay bên trong playlist */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#7E8296] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={`Tìm tên bài hát hoặc nghệ sĩ trong ${tracks.length} bài...`}
          className="w-full pl-10 pr-24 py-2.5 rounded-2xl liquid-input text-sm"
        />
        {searchQuery && (
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            {filteredCount !== null && (
              <span className="text-[11px] text-[#C4B5FD] font-medium tabular-nums">
                {filteredCount}/{tracks.length}
              </span>
            )}
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="p-1 rounded-lg text-[#8E93A8] hover:text-white hover:bg-white/[0.08]"
              title="Xóa từ khóa"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default PlaylistToolbar;
