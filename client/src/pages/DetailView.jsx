import React, { useEffect, useState } from 'react';
import { ArrowLeft, Play, Shuffle, Heart, ArrowUp, ArrowDown, Trash2 } from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import TrackRow from '../components/TrackRow';
import MediaCard from '../components/MediaCard';

export default function DetailView({ detail, onBack, onOpenDetail, onAddToPlaylist }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const playList = usePlayerStore((s) => s.playList);
  const playlists = useLibraryStore((s) => s.playlists);
  const followedArtists = useLibraryStore((s) => s.followedArtists);
  const savedAlbums = useLibraryStore((s) => s.savedAlbums);
  const toggleFollowArtist = useLibraryStore((s) => s.toggleFollowArtist);
  const toggleSaveAlbum = useLibraryStore((s) => s.toggleSaveAlbum);
  const removeTrackFromPlaylist = useLibraryStore((s) => s.removeTrackFromPlaylist);
  const moveTrackInPlaylist = useLibraryStore((s) => s.moveTrackInPlaylist);

  useEffect(() => {
    if (!detail) return;
    if (detail.type === 'local-playlist') {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    const fetcher =
      detail.type === 'artist'
        ? musicProvider.getArtist(detail.id)
        : detail.type === 'album'
        ? musicProvider.getAlbum(detail.id)
        : musicProvider.getPlaylist(detail.id);

    fetcher
      .then((res) => {
        if (active) {
          setData(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [detail?.type, detail?.id]);

  const localPlaylist = detail.type === 'local-playlist' ? playlists.find((p) => p.id === detail.id) : null;
  const viewData = detail.type === 'local-playlist' ? localPlaylist : data;
  const tracks = viewData?.tracks || viewData?.songs || [];

  const isFollowed = detail.type === 'artist' && followedArtists.some((a) => a.id === detail.id);
  const isSavedAlbum = detail.type === 'album' && savedAlbums.some((a) => a.id === detail.id);

  return (
    <div className="space-y-6 pb-10">
      <button onClick={onBack} className="inline-flex items-center gap-2 text-sm text-[#A1A1AA] hover:text-white transition-colors">
        <ArrowLeft className="w-4 h-4" /> Quay lại
      </button>

      {loading ? (
        <div className="h-48 rounded-2xl shimmer" />
      ) : !viewData ? (
        <p className="text-sm text-[#A1A1AA]">Không thể tải dữ liệu chi tiết. Hãy kiểm tra kết nối Backend.</p>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5 p-5 rounded-3xl glass-panel-heavy">
            {viewData.thumbnail ? (
              <img
                src={viewData.thumbnail}
                alt={viewData.title || viewData.name}
                className={`w-36 h-36 sm:w-44 sm:h-44 object-cover shadow-[0_16px_48px_rgba(0,0,0,0.5)] ${
                  detail.type === 'artist' ? 'rounded-full' : 'rounded-2xl'
                }`}
              />
            ) : (
              <div className={`w-36 h-36 rounded-2xl bg-gradient-to-br ${viewData.gradient || 'from-violet-600 to-blue-600'}`} />
            )}

            <div className="flex-1 text-center sm:text-left space-y-2">
              <div className="text-xs uppercase tracking-wider text-[#A78BFA]">
                {detail.type === 'artist' ? 'Nghệ sĩ' : detail.type === 'album' ? 'Album' : 'Playlist'}
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold">{viewData.title || viewData.name}</h1>
              <p className="text-xs text-[#A1A1AA] line-clamp-2">
                {viewData.artist || viewData.author || viewData.subscribers || viewData.description}
                {viewData.year ? ` • ${viewData.year}` : ''}
              </p>

              <div className="pt-2 flex flex-wrap justify-center sm:justify-start gap-2.5">
                {tracks.length > 0 && (
                  <>
                    <button
                      onClick={() => playList(tracks, 0, false)}
                      className="px-5 py-2.5 rounded-full btn-glow text-white font-semibold text-sm inline-flex items-center gap-2"
                    >
                      <Play className="w-4 h-4 fill-current" /> Phát tất cả
                    </button>
                    <button
                      onClick={() => playList(tracks, 0, true)}
                      className="px-4 py-2.5 rounded-full btn-glass text-sm inline-flex items-center gap-2 text-white"
                    >
                      <Shuffle className="w-4 h-4" /> Trộn bài
                    </button>
                  </>
                )}
                {detail.type === 'artist' && (
                  <button
                    onClick={() =>
                      toggleFollowArtist({ id: viewData.id, name: viewData.name, thumbnail: viewData.thumbnail })
                    }
                    className={`px-4 py-2.5 rounded-full text-sm inline-flex items-center gap-2 border transition-all ${
                      isFollowed ? 'border-[#A78BFA] text-[#A78BFA]' : 'border-white/15 text-white hover:border-white/30'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isFollowed ? 'fill-current' : ''}`} />
                    {isFollowed ? 'Đang theo dõi' : 'Theo dõi'}
                  </button>
                )}
                {detail.type === 'album' && (
                  <button
                    onClick={() =>
                      toggleSaveAlbum({
                        id: viewData.id,
                        title: viewData.title,
                        artist: viewData.artist,
                        thumbnail: viewData.thumbnail,
                      })
                    }
                    className={`px-4 py-2.5 rounded-full text-sm inline-flex items-center gap-2 border transition-all ${
                      isSavedAlbum ? 'border-[#A78BFA] text-[#A78BFA]' : 'border-white/15 text-white hover:border-white/30'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isSavedAlbum ? 'fill-current' : ''}`} />
                    {isSavedAlbum ? 'Đã lưu Album' : 'Lưu Album'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            {tracks.map((track, idx) => (
              <div key={`${track.id}-${idx}`} className="flex items-center gap-1">
                <div className="flex-1 min-w-0">
                  <TrackRow track={track} index={idx} list={tracks} onAddToPlaylist={onAddToPlaylist} />
                </div>
                {detail.type === 'local-playlist' && (
                  <div className="flex items-center gap-0.5">
                    <button
                      onClick={() => moveTrackInPlaylist(viewData.id, idx, -1)}
                      className="p-1.5 text-[#A1A1AA] hover:text-white transition-colors"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => moveTrackInPlaylist(viewData.id, idx, 1)}
                      className="p-1.5 text-[#A1A1AA] hover:text-white transition-colors"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => removeTrackFromPlaylist(viewData.id, track.id)}
                      className="p-1.5 text-[#A1A1AA] hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {viewData.albums?.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold">Album</h2>
              <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                {viewData.albums.map((al) => (
                  <MediaCard key={al.id} item={al} onClick={() => onOpenDetail('album', al.id, al)} />
                ))}
              </div>
            </section>
          )}

          {viewData.relatedArtists?.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold">Nghệ sĩ tương tự</h2>
              <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
                {viewData.relatedArtists.map((ar) => (
                  <MediaCard key={ar.id} item={ar} isArtist onClick={() => onOpenDetail('artist', ar.id, ar)} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
