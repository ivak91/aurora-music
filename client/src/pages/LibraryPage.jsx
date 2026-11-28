import React, { useState } from 'react';
import { Heart, ListMusic, Clock, Plus, Play, Trash2 } from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import TrackRow from '../components/TrackRow';
import MediaCard from '../components/MediaCard';

export default function LibraryPage({ onOpenDetail, onCreatePlaylist, onAddToPlaylist }) {
  const [tab, setTab] = useState('playlists');
  const playlists = useLibraryStore((s) => s.playlists);
  const favorites = useLibraryStore((s) => s.favorites);
  const history = useLibraryStore((s) => s.history);
  const followedArtists = useLibraryStore((s) => s.followedArtists);
  const savedAlbums = useLibraryStore((s) => s.savedAlbums);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);
  const playList = usePlayerStore((s) => s.playList);

  return (
    <div className="space-y-6 pb-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold">Thư viện cá nhân</h1>
        <button
          onClick={onCreatePlaylist}
          className="px-4 py-2 rounded-xl bg-[#A78BFA] text-[#09090D] font-semibold text-xs flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> Tạo Playlist
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {[
          { id: 'playlists', label: `Playlist (${playlists.length})` },
          { id: 'favorites', label: `Yêu thích (${favorites.length})` },
          { id: 'history', label: `Lịch sử (${history.length})` },
          { id: 'artists', label: `Nghệ sĩ (${followedArtists.length})` },
          { id: 'albums', label: `Album (${savedAlbums.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${
              tab === t.id ? 'bg-[#A78BFA] text-[#09090D]' : 'bg-[#15151D] text-[#A1A1AA] border border-white/10'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'playlists' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {playlists.length === 0 && (
            <p className="text-sm text-[#A1A1AA] col-span-full py-8 text-center">
              Chưa có playlist cá nhân nào. Hãy nhấn "Tạo Playlist" để bắt đầu.
            </p>
          )}
          {playlists.map((pl) => (
            <div
              key={pl.id}
              onClick={() => onOpenDetail('local-playlist', pl.id, pl)}
              className="p-4 rounded-2xl bg-[#15151D] border border-white/5 hover:border-[#A78BFA]/40 cursor-pointer flex items-center gap-4"
            >
              <div
                className={`w-16 h-16 rounded-xl bg-gradient-to-br ${pl.gradient} flex items-center justify-center flex-shrink-0`}
              >
                <ListMusic className="w-7 h-7 text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold truncate">{pl.title}</div>
                <div className="text-xs text-[#A1A1AA]">{pl.tracks.length} bài hát</div>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  deletePlaylist(pl.id);
                }}
                className="p-2 text-[#A1A1AA] hover:text-red-400"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'favorites' && (
        <div className="space-y-3">
          {favorites.length > 0 && (
            <button
              onClick={() => playList(favorites)}
              className="px-4 py-2 rounded-full bg-white text-[#09090D] font-semibold text-xs inline-flex items-center gap-2"
            >
              <Play className="w-4 h-4 fill-current" /> Phát tất cả bài yêu thích
            </button>
          )}
          {favorites.length === 0 ? (
            <p className="text-sm text-[#A1A1AA] py-8 text-center">Chưa có bài hát yêu thích nào.</p>
          ) : (
            favorites.map((t, i) => (
              <TrackRow key={t.id} track={t} index={i} list={favorites} onAddToPlaylist={onAddToPlaylist} />
            ))
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-1">
          {history.length === 0 ? (
            <p className="text-sm text-[#A1A1AA] py-8 text-center">Lịch sử nghe nhạc đang trống.</p>
          ) : (
            history.map((t, i) => (
              <TrackRow key={`${t.id}-${i}`} track={t} index={i} list={history} onAddToPlaylist={onAddToPlaylist} />
            ))
          )}
        </div>
      )}

      {tab === 'artists' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {followedArtists.map((a) => (
            <MediaCard key={a.id} item={a} isArtist onClick={() => onOpenDetail('artist', a.id, a)} />
          ))}
        </div>
      )}

      {tab === 'albums' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {savedAlbums.map((al) => (
            <MediaCard key={al.id} item={al} onClick={() => onOpenDetail('album', al.id, al)} />
          ))}
        </div>
      )}
    </div>
  );
}
