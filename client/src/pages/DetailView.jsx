import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Play, Shuffle, Heart, ArrowUp, ArrowDown, Trash2, RefreshCw } from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { getHighResThumbnail } from '../utils/format';
import TrackRow from '../components/TrackRow';
import MediaCard from '../components/MediaCard';
import HorizontalCarousel from '../components/HorizontalCarousel';
import HdImage from '../components/HdImage';
import PlaylistToolbar from '../components/PlaylistToolbar';

export default function DetailView({ detail, onBack, onOpenDetail, onAddToPlaylist }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [slowLoading, setSlowLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [retryTick, setRetryTick] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');

  const playList = usePlayerStore((s) => s.playList);
  const playlists = useLibraryStore((s) => s.playlists);
  const followedArtists = useLibraryStore((s) => s.followedArtists);
  const savedAlbums = useLibraryStore((s) => s.savedAlbums);
  const toggleFollowArtist = useLibraryStore((s) => s.toggleFollowArtist);
  const toggleSaveAlbum = useLibraryStore((s) => s.toggleSaveAlbum);
  const renamePlaylist = useLibraryStore((s) => s.renamePlaylist);
  const removeDuplicateTracks = useLibraryStore((s) => s.removeDuplicateTracks);
  const removeTrackFromPlaylist = useLibraryStore((s) => s.removeTrackFromPlaylist);
  const moveTrackInPlaylist = useLibraryStore((s) => s.moveTrackInPlaylist);

  useEffect(() => {
    setSearchQuery('');
  }, [detail?.type, detail?.id]);

  useEffect(() => {
    if (!detail) return;
    if (detail.type === 'local-playlist') {
      setLoading(false);
      return;
    }
    let active = true;
    setErrorMsg('');
    setSlowLoading(false);

    const cached = retryTick === 0 ? musicProvider.getCachedDetail(detail.type, detail.id) : null;
    if (cached?.data) {
      setData(cached.data);
      setLoading(false);
      if (cached.isFresh) {
        return () => {
          active = false;
        };
      }
    } else {
      setData(null);
      setLoading(true);
    }

    const slowTimer = setTimeout(() => {
      if (active) setSlowLoading(true);
    }, 3500);

    const fetcher =
      detail.type === 'artist'
        ? musicProvider.getArtist(detail.id, detail.meta)
        : detail.type === 'album'
        ? musicProvider.getAlbum(detail.id)
        : musicProvider.getPlaylist(detail.id);

    fetcher
      .then((res) => {
        if (active) {
          setData(res);
          setErrorMsg('');
          setLoading(false);
          setSlowLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          const isTimeout = err?.name === 'AbortError';
          const reason = isTimeout
            ? 'Máy chủ Render Free đang ngủ đông hoặc phản hồi quá chậm.'
            : err?.message
            ? `Lỗi máy chủ (${err.message}).`
            : 'Không thể kết nối tới Backend.';
          setErrorMsg(reason);
          setLoading(false);
          setSlowLoading(false);
        }
      });
    return () => {
      active = false;
      clearTimeout(slowTimer);
    };
  }, [detail?.type, detail?.id, retryTick]);

  const localPlaylist = detail.type === 'local-playlist' ? playlists.find((p) => p.id === detail.id) : null;
  const viewData = detail.type === 'local-playlist' ? localPlaylist : data;
  const tracks = viewData?.tracks || viewData?.songs || [];
  const hdThumb = getHighResThumbnail(viewData?.thumbnail || detail?.meta?.thumbnail);

  const isLocalPlaylist = detail.type === 'local-playlist';
  const isFollowed = detail.type === 'artist' && followedArtists.some((a) => a.id === detail.id);
  const isSavedAlbum = detail.type === 'album' && savedAlbums.some((a) => a.id === detail.id);

  // Lọc danh sách bài hát theo từ khóa tìm kiếm (giữ nguyên chỉ số gốc để sắp xếp/xóa chính xác)
  const filteredTrackEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const mapped = tracks.map((track, origIdx) => ({ track, origIdx }));
    if (!q) return mapped;
    return mapped.filter(({ track }) => {
      const title = (track.title || '').toLowerCase();
      const artist = (track.artist || track.author || '').toLowerCase();
      return title.includes(q) || artist.includes(q);
    });
  }, [tracks, searchQuery]);

  const showToolbar = isLocalPlaylist || tracks.length >= 6;

  return (
    <div className="space-y-6 pb-10">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full liquid-btn-ghost text-xs font-medium"
      >
        <ArrowLeft className="w-4 h-4" /> Quay lại
      </button>

      {loading ? (
        <div className="p-6 rounded-3xl liquid-glass space-y-3">
          <div className="h-36 rounded-2xl bg-white/[0.04] animate-pulse" />
          {slowLoading && (
            <p className="text-xs text-[#C4B5FD] text-center">
              Đang đánh thức máy chủ Backend Render Free (có thể mất 20–45 giây)...
            </p>
          )}
        </div>
      ) : !viewData ? (
        <div className="p-6 rounded-3xl liquid-glass space-y-3 max-w-lg">
          <p className="text-sm font-medium text-white">Không thể tải dữ liệu chi tiết.</p>
          <p className="text-xs text-[#8E93A8]">
            {errorMsg || 'Hãy kiểm tra kết nối Backend.'} (API: {musicProvider.apiBase})
          </p>
          <button
            onClick={() => setRetryTick((t) => t + 1)}
            className="px-4 py-2 rounded-full liquid-btn-primary text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Thử lại ngay
          </button>
        </div>
      ) : (
        <>
          {/* Hero Header with Crisp Tinted Artwork Backdrop */}
          <div className="relative overflow-hidden flex flex-col sm:flex-row items-center sm:items-end gap-5 p-6 rounded-3xl liquid-glass">
            {hdThumb && (
              <>
                <img
                  src={hdThumb}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover object-center opacity-25 scale-105 blur-[18px] saturate-[1.8] pointer-events-none"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#07080E]/85 via-[#07080E]/60 to-[#07080E]/80 pointer-events-none" />
              </>
            )}

            <div className="relative z-10 flex-shrink-0">
              {hdThumb ? (
                <div
                  className={`w-36 h-36 sm:w-44 sm:h-44 overflow-hidden shadow-2xl border border-white/15 bg-black/40 ${
                    detail.type === 'artist' ? 'rounded-full' : 'rounded-2xl'
                  }`}
                >
                  <HdImage
                    src={viewData.thumbnail || detail?.meta?.thumbnail}
                    alt={viewData.title || viewData.name}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div
                  className={`w-36 h-36 rounded-2xl bg-gradient-to-br ${
                    viewData.gradient || 'from-violet-600 to-blue-600'
                  } border border-white/15`}
                />
              )}
            </div>

            <div className="relative z-10 flex-1 text-center sm:text-left space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#C4B5FD]">
                {detail.type === 'artist' ? 'Nghệ sĩ' : detail.type === 'album' ? 'Album' : 'Playlist'}
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
                {viewData.title || viewData.name}
              </h1>
              {(detail.type !== 'artist' || viewData.description) && (
                <p className="text-xs text-[#B2B7CA] line-clamp-2">
                  {detail.type === 'artist'
                    ? viewData.description
                    : viewData.artist || viewData.author || viewData.description || `${tracks.length} bài hát`}
                  {viewData.year ? ` • ${viewData.year}` : ''}
                </p>
              )}

              <div className="pt-2 flex flex-wrap justify-center sm:justify-start gap-2.5">
                {tracks.length > 0 && (
                  <>
                    <button
                      onClick={() => playList(tracks, 0, false)}
                      className="px-5 py-2.5 rounded-full liquid-btn-primary font-semibold text-sm inline-flex items-center gap-2"
                    >
                      <Play className="w-4 h-4 fill-current" /> Phát tất cả
                    </button>
                    <button
                      onClick={() => playList(tracks, 0, true)}
                      className="px-4 py-2.5 rounded-full liquid-btn-ghost text-sm inline-flex items-center gap-2"
                    >
                      <Shuffle className="w-4 h-4" /> Trộn bài
                    </button>
                  </>
                )}
                {detail.type === 'artist' && (
                  <button
                    onClick={() =>
                      toggleFollowArtist({ id: viewData.id, name: viewData.name, thumbnail: hdThumb })
                    }
                    className={`px-4 py-2.5 rounded-full text-sm inline-flex items-center gap-2 ${
                      isFollowed ? 'liquid-pill-active' : 'liquid-btn-ghost'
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
                        thumbnail: hdThumb,
                      })
                    }
                    className={`px-4 py-2.5 rounded-full text-sm inline-flex items-center gap-2 ${
                      isSavedAlbum ? 'liquid-pill-active' : 'liquid-btn-ghost'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isSavedAlbum ? 'fill-current' : ''}`} />
                    {isSavedAlbum ? 'Đã lưu Album' : 'Lưu Album'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Quản lý Playlist nâng cao (Tìm trong playlist, đổi tên, lọc bài trùng) */}
          {showToolbar && (
            <PlaylistToolbar
              playlist={viewData}
              tracks={tracks}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onRenamePlaylist={renamePlaylist}
              onRemoveDuplicates={removeDuplicateTracks}
              canManage={isLocalPlaylist}
              filteredCount={filteredTrackEntries.length}
            />
          )}

          {tracks.length > 0 && (
            <section className="space-y-2.5">
              {detail.type === 'artist' && <h2 className="text-lg font-bold text-white px-1">Bài hát nổi bật</h2>}
              {filteredTrackEntries.length === 0 ? (
                <div className="p-8 rounded-3xl liquid-glass text-center text-sm text-[#8E93A8]">
                  Không tìm thấy bài hát nào khớp với “{searchQuery}”.
                </div>
              ) : (
                <div className="p-2 sm:p-3 rounded-3xl liquid-glass space-y-1">
                  {filteredTrackEntries.map(({ track, origIdx }) => (
                    <div key={`${track.id}-${origIdx}`} className="flex items-center gap-1">
                      <div className="flex-1 min-w-0">
                        <TrackRow track={track} index={origIdx} list={tracks} onAddToPlaylist={onAddToPlaylist} />
                      </div>
                      {isLocalPlaylist && (
                        <div className="flex items-center gap-0.5">
                          {!searchQuery.trim() && (
                            <>
                              <button
                                onClick={() => moveTrackInPlaylist(viewData.id, origIdx, -1)}
                                className="p-1.5 rounded-lg text-[#8E93A8] hover:text-white hover:bg-white/[0.08]"
                                title="Đẩy lên"
                              >
                                <ArrowUp className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => moveTrackInPlaylist(viewData.id, origIdx, 1)}
                                className="p-1.5 rounded-lg text-[#8E93A8] hover:text-white hover:bg-white/[0.08]"
                                title="Đẩy xuống"
                              >
                                <ArrowDown className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => removeTrackFromPlaylist(viewData.id, track.id)}
                            className="p-1.5 rounded-lg text-[#8E93A8] hover:text-red-400 hover:bg-white/[0.08]"
                            title="Xóa khỏi playlist"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {viewData.albums?.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-white">Album</h2>
              <HorizontalCarousel>
                {viewData.albums.map((al) => (
                  <MediaCard key={al.id} item={al} onClick={() => onOpenDetail('album', al.id, al)} />
                ))}
              </HorizontalCarousel>
            </section>
          )}

          {viewData.singles?.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-white">Đĩa đơn & EP</h2>
              <HorizontalCarousel>
                {viewData.singles.map((sg) => (
                  <MediaCard key={sg.id} item={sg} onClick={() => onOpenDetail('album', sg.id, sg)} />
                ))}
              </HorizontalCarousel>
            </section>
          )}

          {viewData.relatedArtists?.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-white">Nghệ sĩ tương tự</h2>
              <HorizontalCarousel>
                {viewData.relatedArtists.map((ar) => (
                  <MediaCard key={ar.id} item={ar} isArtist onClick={() => onOpenDetail('artist', ar.id, ar)} />
                ))}
              </HorizontalCarousel>
            </section>
          )}
        </>
      )}
    </div>
  );
}
