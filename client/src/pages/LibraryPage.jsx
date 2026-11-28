import React, { useState } from 'react';
import { ListMusic, Plus, Play, Trash2 } from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import TrackRow from '../components/TrackRow';
import MediaCard from '../components/MediaCard';
import HdImage from '../components/HdImage';
import AuroraStats from '../components/AuroraStats';

export default function LibraryPage({ onOpenDetail, onCreatePlaylist, onAddToPlaylist }) {
  const [tab, setTab] = useState('playlists');
  const playlists = useLibraryStore((s) => s.playlists);
  const favorites = useLibraryStore((s) => s.favorites);
  const history = useLibraryStore((s) => s.history);
  const followedArtists = useLibraryStore((s) => s.followedArtists);
  const savedAlbums = useLibraryStore((s) => s.savedAlbums);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);
  const playList = usePlayerStore((s) => s.playList);
  const playTrack = usePlayerStore((s) => s.playTrack);

  return (
    <div className="space-y-6 pb-10">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">Thư viện cá nhân</h1>
        <button
          onClick={onCreatePlaylist}
          className="px-4 py-2.5 rounded-2xl liquid-btn-primary font-semibold text-xs flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> Tạo Playlist
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {[
          { id: 'playlists', label: `Playlist (${playlists.length})` },
          { id: 'favorites', label: `Yêu thích (${favorites.length})` },
          { id: 'history', label: `Lịch sử (${history.length})` },
          { id: 'stats', label: 'Thống kê (Stats)' },
          { id: 'artists', label: `Nghệ sĩ (${followedArtists.length})` },
          { id: 'albums', label: `Album (${savedAlbums.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${
              tab === t.id ? 'liquid-pill-active' : 'liquid-pill'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'playlists' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {playlists.length === 0 && (
            <p className="text-sm text-[#8E93A8] col-span-full py-10 text-center">
              Chưa có playlist cá nhân nào. Hãy nhấn "Tạo Playlist" để bắt đầu.
            </p>
          )}
          {playlists.map((pl) => (
            <div
              key={pl.id}
              onClick={() => onOpenDetail('local-playlist', pl.id, pl)}
              className="p-4 rounded-3xl liquid-card cursor-pointer flex items-center gap-4"
            >
              <div
                className={`w-16 h-16 rounded-2xl bg-gradient-to-br ${pl.gradient} flex items-center justify-center flex-shrink-0 shadow-lg border border-white/15`}
              >
                <ListMusic className="w-7 h-7 text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-white truncate">{pl.title}</div>
                <div className="text-xs text-[#8E93A8] mt-0.5">{pl.tracks.length} bài hát</div>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  deletePlaylist(pl.id);
                }}
                className="p-2 rounded-xl text-[#8E93A8] hover:text-red-400 hover:bg-white/[0.06]"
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
              className="px-4 py-2.5 rounded-full liquid-btn-primary font-semibold text-xs inline-flex items-center gap-2"
            >
              <Play className="w-4 h-4 fill-current" /> Phát tất cả bài yêu thích
            </button>
          )}
          {favorites.length === 0 ? (
            <p className="text-sm text-[#8E93A8] py-10 text-center">Chưa có bài hát yêu thích nào.</p>
          ) : (
            <div className="p-2 sm:p-3 rounded-3xl liquid-glass space-y-1">
              {favorites.map((t, i) => (
                <TrackRow key={t.id} track={t} index={i} list={favorites} onAddToPlaylist={onAddToPlaylist} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div>
          {history.length === 0 ? (
            <p className="text-sm text-[#8E93A8] py-10 text-center">Lịch sử nghe nhạc đang trống.</p>
          ) : (
            <div className="p-2 sm:p-3 rounded-3xl liquid-glass space-y-1">
              {history.map((t, i) => (
                <TrackRow key={`${t.id}-${i}`} track={t} index={i} list={history} onAddToPlaylist={onAddToPlaylist} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'stats' && (
        <AuroraStats
          history={history}
          onPlayTrack={(track) => playTrack(track, history)}
          HdImageComponent={HdImage}
        />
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
