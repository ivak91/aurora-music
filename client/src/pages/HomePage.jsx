import React, { useCallback, useEffect, useState } from 'react';
import { History, MicVocal, Flame, Disc, Radio, Music2, RefreshCw } from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { getGreeting } from '../utils/format';
import MediaCard from '../components/MediaCard';
import HorizontalCarousel from '../components/HorizontalCarousel';
import TrackRow from '../components/TrackRow';

function SectionRow({ title, icon: Icon, iconBoxClass = 'bg-violet-500/15 border-violet-400/25', iconClass = 'text-[#C4B5FD]', children }) {
  return (
    <section className="space-y-3.5 cv-auto">
      <div className="flex items-center gap-2.5">
        {Icon && (
          <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shadow-inner ${iconBoxClass}`}>
            <Icon className={`w-4 h-4 ${iconClass}`} />
          </div>
        )}
        <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">{title}</h2>
      </div>
      <HorizontalCarousel>{children}</HorizontalCarousel>
    </section>
  );
}

export default function HomePage({ onOpenDetail, onAddToPlaylist }) {
  // Instant synchronous hydration from localStorage (zero wait when reopening app!)
  const [data, setData] = useState(() => {
    const cached = musicProvider.getCachedHome();
    return cached?.data ? { ...cached.data, fromCache: true, cachedAt: cached.ts } : null;
  });
  const [loading, setLoading] = useState(() => !musicProvider.getCachedHome()?.data);
  const [refreshing, setRefreshing] = useState(false);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const history = useLibraryStore((s) => s.history);

  const loadHome = useCallback(async (forceRefresh = false) => {
    const cached = musicProvider.getCachedHome();
    if (!forceRefresh && cached?.isFresh && cached.data?.mode === 'ytmusic') {
      setData({ ...cached.data, fromCache: true, cachedAt: cached.ts });
      setLoading(false);
      return;
    }

    if (cached?.data || forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const res = await musicProvider.getHome({ forceRefresh });
      if (res) setData(res);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cached = musicProvider.getCachedHome();
    if (cached?.isFresh && cached.data?.mode === 'ytmusic') {
      setData({ ...cached.data, fromCache: true, cachedAt: cached.ts });
      setLoading(false);
      return () => {
        active = false;
      };
    }

    if (cached?.data) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    musicProvider.getHome({ forceRefresh: false }).then((res) => {
      if (active) {
        setData(res);
        setLoading(false);
        setRefreshing(false);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const vn = data?.vietnam;
  const trending = vn?.trendingVietnam?.length ? vn.trendingVietnam : data?.home?.trending || [];

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">{getGreeting()}</h1>
          <p className="hidden sm:block text-sm text-[#8E93A8] mt-1">
            Khám phá nhạc Việt Nam, Remix & DJ, Album và bảng xếp hạng mới nhất.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {data?.mode === 'fallback' && (
            <div className="text-xs px-3.5 py-1.5 rounded-full bg-amber-500/12 text-amber-300 border border-amber-400/20">
              Chế độ dự phòng (Audius)
            </div>
          )}
          <button
            onClick={() => loadHome(true)}
            disabled={refreshing || loading}
            className="px-3.5 py-2 rounded-full liquid-btn-ghost text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
            title="Tải dữ liệu mới nhất từ máy chủ"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#C4B5FD] ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Đang làm mới...' : 'Làm mới'}</span>
          </button>
        </div>
      </div>

      {history.length > 0 && (
        <SectionRow title="Nghe gần đây" icon={History} iconBoxClass="bg-sky-500/15 border-sky-400/30" iconClass="text-sky-300">
          {history.slice(0, 10).map((track) => (
            <MediaCard key={track.id} item={track} onClick={() => playTrack(track, history)} />
          ))}
        </SectionRow>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-56 rounded-2xl liquid-glass animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {trending.length > 0 && (
            <section className="space-y-3.5">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-xl bg-violet-500/15 border border-violet-400/20 flex items-center justify-center">
                  <Flame className="w-4 h-4 text-[#C4B5FD]" />
                </div>
                <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">Trending Việt Nam</h2>
              </div>
              <div className="p-2 sm:p-3 rounded-3xl liquid-glass grid grid-cols-1 md:grid-cols-2 gap-1">
                {trending.slice(0, 10).map((track, i) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={i}
                    list={trending}
                    onAddToPlaylist={onAddToPlaylist}
                  />
                ))}
              </div>
            </section>
          )}

          {vn?.remixAndDj?.length > 0 && (
            <SectionRow title="Remix & DJ Việt Nam (Vinahouse • TikTok Remix)" icon={Radio} iconBoxClass="bg-cyan-500/15 border-cyan-400/30" iconClass="text-cyan-300">
              {vn.remixAndDj.map((track) => (
                <MediaCard key={track.id} item={track} onClick={() => playTrack(track, vn.remixAndDj)} />
              ))}
            </SectionRow>
          )}

          {vn?.vietnameseMusic?.length > 0 && (
            <SectionRow title="Nhạc Việt Nam (V-Pop • Rap Việt)" icon={Music2} iconBoxClass="bg-violet-500/15 border-violet-400/30" iconClass="text-violet-300">
              {vn.vietnameseMusic.map((track) => (
                <MediaCard key={track.id} item={track} onClick={() => playTrack(track, vn.vietnameseMusic)} />
              ))}
            </SectionRow>
          )}

          {vn?.vietnameseArtists?.length > 0 && (
            <SectionRow title="Nghệ sĩ Việt Nam" icon={MicVocal} iconBoxClass="bg-fuchsia-500/15 border-fuchsia-400/30" iconClass="text-fuchsia-300">
              {vn.vietnameseArtists.map((artist) => (
                <MediaCard
                  key={artist.id}
                  item={artist}
                  isArtist
                  onClick={() => onOpenDetail('artist', artist.id, artist)}
                />
              ))}
            </SectionRow>
          )}

          {vn?.newAlbums?.length > 0 && (
            <SectionRow title="Album mới & Nổi bật" icon={Disc} iconBoxClass="bg-indigo-500/15 border-indigo-400/30" iconClass="text-indigo-300">
              {vn.newAlbums.map((album) => (
                <MediaCard key={album.id} item={album} onClick={() => onOpenDetail('album', album.id, album)} />
              ))}
            </SectionRow>
          )}

          {vn?.vietnamesePlaylists?.length > 0 && (
            <SectionRow title="Playlist Việt Nam" icon={Music2} iconBoxClass="bg-emerald-500/15 border-emerald-400/30" iconClass="text-emerald-300">
              {vn.vietnamesePlaylists.map((pl) => (
                <MediaCard key={pl.id} item={pl} onClick={() => onOpenDetail('playlist', pl.id, pl)} />
              ))}
            </SectionRow>
          )}
        </>
      )}
    </div>
  );
}
