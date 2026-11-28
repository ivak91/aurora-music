import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, Flame, Disc, Radio, Music2, RefreshCw, Play, Wand2, SlidersHorizontal } from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { getGreeting } from '../utils/format';
import MediaCard from '../components/MediaCard';
import TrackRow from '../components/TrackRow';


const MOOD_TABS = [
  { id: 'auto', label: 'Tự động theo gu' },
  { id: 'chill', label: 'Chill & Thư giãn' },
  { id: 'energy', label: 'Sôi động / Remix' },
  { id: 'sad', label: 'Buồn & Tâm trạng' },
  { id: 'focus', label: 'Đêm khuya / Tập trung' },
  { id: 'rap', label: 'Rap & Hip-Hop' },
];

function SectionRow({ title, icon: Icon, children }) {
  return (
    <section className="space-y-3.5 cv-auto">
      <div className="flex items-center gap-2.5">
        {Icon && (
          <div className="w-7 h-7 rounded-xl bg-violet-500/15 border border-violet-400/20 flex items-center justify-center">
            <Icon className="w-4 h-4 text-[#C4B5FD]" />
          </div>
        )}
        <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">{title}</h2>
      </div>
      <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">{children}</div>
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
  const playList = usePlayerStore((s) => s.playList);
  const autoMixTransition = usePlayerStore((s) => s.autoMixTransition);
  const toggleAutoMixTransition = usePlayerStore((s) => s.toggleAutoMixTransition);
  const history = useLibraryStore((s) => s.history);
  const favorites = useLibraryStore((s) => s.favorites);

  const [selectedMood, setSelectedMood] = useState('auto');
  const [moodMix, setMoodMix] = useState(null);
  const [mixLoading, setMixLoading] = useState(true);

  const loadMoodMix = useCallback(
    async (moodId, forceRefresh = false) => {
      setMixLoading(true);
      const res = await musicProvider.getMoodMix({
        mood: moodId,
        history,
        favorites,
        forceRefresh,
      });
      setMoodMix(res);
      setMixLoading(false);
    },
    [history, favorites]
  );

  useEffect(() => {
    let active = true;
    setMixLoading(true);
    musicProvider
      .getMoodMix({ mood: selectedMood, history, favorites, forceRefresh: false })
      .then((res) => {
        if (active) {
          setMoodMix(res);
          setMixLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [selectedMood, history.length, favorites.length]);

  const loadHome = useCallback(async (forceRefresh = false) => {
    const cached = musicProvider.getCachedHome();
    if (!forceRefresh && cached?.isFresh && cached.data?.mode === 'ytmusic') {
      setData({ ...cached.data, fromCache: true, cachedAt: cached.ts });
      setLoading(false);
      return;
    }

    if (forceRefresh || cached?.data) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    const res = await musicProvider.getHome({ forceRefresh });
    setData(res);
    setLoading(false);
    setRefreshing(false);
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
          <p className="text-sm text-[#8E93A8] mt-1">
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
        <SectionRow title="Nghe gần đây" icon={Sparkles}>
          {history.slice(0, 10).map((track) => (
            <MediaCard key={track.id} item={track} onClick={() => playTrack(track, history)} />
          ))}
        </SectionRow>
      )}

      {/* Auto-Mix & Personalized Mood Recommendations */}
      <section className="p-4 sm:p-5 rounded-3xl liquid-glass space-y-4 cv-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-xl bg-violet-500/20 border border-violet-400/30 flex items-center justify-center">
                <Wand2 className="w-4 h-4 text-[#C4B5FD]" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                Auto-Mix & Gợi ý theo tâm trạng
              </h2>
            </div>
            <p className="text-xs text-[#9498AC]">
              {moodMix?.subtitle || 'Tự động pha trộn bài hát hợp gu từ lịch sử nghe gần đây của bạn.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={toggleAutoMixTransition}
              className={`px-3 py-2 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                autoMixTransition
                  ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                  : 'liquid-btn-ghost text-[#9CA1B4]'
              }`}
              title="Tự động nhỏ dần cuối bài và lớn dần đầu bài kế tiếp"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Chuyển bài mượt: {autoMixTransition ? 'Bật' : 'Tắt'}</span>
            </button>

            <button
              onClick={() => loadMoodMix(selectedMood, true)}
              disabled={mixLoading}
              className="px-3 py-2 rounded-full liquid-btn-ghost text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              title="Tạo lại danh sách mix mới"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${mixLoading ? 'animate-spin' : ''}`} />
              <span>Mix lại</span>
            </button>

            {moodMix?.tracks?.length > 0 && (
              <button
                onClick={() => playList(moodMix.tracks, 0, false)}
                className="px-4 py-2 rounded-full liquid-btn-primary text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Phát Auto-Mix ({moodMix.tracks.length} bài)</span>
              </button>
            )}
          </div>
        </div>

        {/* Mood Selector Pills */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          {MOOD_TABS.map((m) => (
            <button
              key={m.id}
              onClick={() => setSelectedMood(m.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-all ${
                selectedMood === m.id ? 'liquid-pill-active' : 'liquid-pill'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Recommended Mix Tracks Row */}
        {mixLoading ? (
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex-shrink-0 w-40 sm:w-44 h-52 rounded-2xl bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        ) : moodMix?.tracks?.length > 0 ? (
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {moodMix.tracks.map((track) => (
              <MediaCard
                key={track.id}
                item={track}
                onClick={() => playTrack(track, moodMix.tracks)}
              />
            ))}
          </div>
        ) : (
          <p className="text-xs text-[#8E93A8] py-4">
            Hãy nghe thử 1–2 bài hát bất kỳ để Aurora Music học gu nhạc và tự động mix theo tâm trạng của bạn.
          </p>
        )}
      </section>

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
            <SectionRow title="Remix & DJ Việt Nam (Vinahouse • TikTok Remix)" icon={Radio}>
              {vn.remixAndDj.map((track) => (
                <MediaCard key={track.id} item={track} onClick={() => playTrack(track, vn.remixAndDj)} />
              ))}
            </SectionRow>
          )}

          {vn?.vietnameseMusic?.length > 0 && (
            <SectionRow title="Nhạc Việt Nam (V-Pop • Rap Việt)" icon={Music2}>
              {vn.vietnameseMusic.map((track) => (
                <MediaCard key={track.id} item={track} onClick={() => playTrack(track, vn.vietnameseMusic)} />
              ))}
            </SectionRow>
          )}

          {vn?.vietnameseArtists?.length > 0 && (
            <SectionRow title="Nghệ sĩ Việt Nam" icon={Sparkles}>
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
            <SectionRow title="Album mới & Nổi bật" icon={Disc}>
              {vn.newAlbums.map((album) => (
                <MediaCard key={album.id} item={album} onClick={() => onOpenDetail('album', album.id, album)} />
              ))}
            </SectionRow>
          )}

          {vn?.vietnamesePlaylists?.length > 0 && (
            <SectionRow title="Playlist Việt Nam" icon={Music2}>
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
