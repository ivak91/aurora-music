import React, { useCallback, useEffect, useState } from 'react';
import { Users, Search as SearchIcon, X, Globe2, Crown, Heart, RefreshCw } from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { useLibraryStore } from '../stores/useLibraryStore';
import MediaCard from '../components/MediaCard';
import HorizontalCarousel from '../components/HorizontalCarousel';

const CATEGORIES = [
  { id: 'all', label: 'Toàn cầu' },
  { id: 'usuk', label: 'US-UK' },
  { id: 'kpop', label: 'K-Pop' },
  { id: 'jpop', label: 'J-Pop & Anime' },
  { id: 'edm', label: 'EDM & DJ' },
  { id: 'vn', label: 'Việt Nam' },
];

const QUICK_ARTISTS = [
  'The Weeknd',
  'Billie Eilish',
  'G-DRAGON',
  'YOASOBI',
  'Kendrick Lamar',
  'Alan Walker',
  'Fujii Kaze',
  'Taylor Swift',
  'BLACKPINK',
  'RPT MCK',
];

export default function ArtistsPage({ onOpenDetail }) {
  const [category, setCategory] = useState('all');
  const [artists, setArtists] = useState(() => musicProvider.getCachedArtistsExplore('all')?.data?.artists || []);
  const [sectionLabel, setSectionLabel] = useState(
    () => musicProvider.getCachedArtistsExplore('all')?.data?.label || 'Nghệ sĩ Toàn cầu'
  );
  const [loading, setLoading] = useState(() => !musicProvider.getCachedArtistsExplore('all')?.data?.artists?.length);
  const [refreshing, setRefreshing] = useState(false);

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const followedArtists = useLibraryStore((s) => s.followedArtists);

  const loadCategory = useCallback(async (cat, forceRefresh = false) => {
    const cached = musicProvider.getCachedArtistsExplore(cat);
    if (!forceRefresh && cached?.data?.artists?.length) {
      setArtists(cached.data.artists);
      setSectionLabel(cached.data.label || 'Nghệ sĩ');
      setLoading(false);
      if (cached.isFresh) return;
      setRefreshing(true);
    } else if (forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const res = await musicProvider.getArtistsExplore(cat, { forceRefresh });
      if (res) {
        setArtists(res.artists || []);
        setSectionLabel(res.label || 'Nghệ sĩ');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Load curated category artists with instant localStorage hydration
  useEffect(() => {
    let active = true;
    const cached = musicProvider.getCachedArtistsExplore(category);
    if (cached?.data?.artists?.length) {
      setArtists(cached.data.artists);
      setSectionLabel(cached.data.label || 'Nghệ sĩ');
      setLoading(false);
      if (cached.isFresh) {
        setRefreshing(false);
        return () => {
          active = false;
        };
      }
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    musicProvider.getArtistsExplore(category, { forceRefresh: false }).then((res) => {
      if (active) {
        setArtists(res?.artists || []);
        setSectionLabel(res?.label || 'Nghệ sĩ');
        setLoading(false);
        setRefreshing(false);
      }
    });
    return () => {
      active = false;
    };
  }, [category]);

  // Live artist search worldwide
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const found = await musicProvider.search(q, 'artists');
        if (!cancelled) setSearchResults(found || []);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="space-y-7 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C4B5FD] mb-1">
            <Globe2 className="w-3.5 h-3.5" /> Khám phá không giới hạn
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">Nghệ sĩ</h1>
          <p className="text-sm text-[#8E93A8] mt-1">
            Tìm và nghe toàn bộ bài hát, album, đĩa đơn của nghệ sĩ US-UK, K-Pop, J-Pop, EDM và Việt Nam.
          </p>
        </div>

        {!query.trim() && (
          <button
            onClick={() => loadCategory(category, true)}
            disabled={refreshing || loading}
            className="px-3.5 py-2 rounded-full liquid-btn-ghost text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
            title="Cập nhật danh sách nghệ sĩ từ máy chủ"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#C4B5FD] ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Đang làm mới...' : 'Làm mới'}</span>
          </button>
        )}
      </div>

      {/* Instant Artist Search Box */}
      <div className="space-y-3">
        <div className="relative">
          <SearchIcon className="w-5 h-5 text-[#7E8296] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm bất kỳ nghệ sĩ nào trên thế giới (vd: The Weeknd, G-DRAGON, YOASOBI, Drake...)"
            className="w-full pl-12 pr-11 py-3.5 rounded-2xl liquid-input text-sm"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#8E93A8] hover:text-white hover:bg-white/[0.08]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {!query.trim() && (
          <div className="flex gap-2 overflow-x-auto no-scrollbar">
            {QUICK_ARTISTS.map((name) => (
              <button
                key={name}
                onClick={() => setQuery(name)}
                className="px-3 py-1.5 rounded-full liquid-pill text-xs whitespace-nowrap"
              >
                {name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Live Search Results Mode */}
      {query.trim() ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">
              Kết quả nghệ sĩ cho “{query.trim()}”
            </h2>
            <button
              onClick={() => setQuery('')}
              className="text-xs text-[#C4B5FD] hover:text-white"
            >
              Quay lại danh mục
            </button>
          </div>

          {searching ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="h-52 rounded-2xl liquid-glass animate-pulse" />
              ))}
            </div>
          ) : searchResults.length === 0 ? (
            <p className="text-center text-sm text-[#8E93A8] py-12">
              Không tìm thấy nghệ sĩ phù hợp. Thử nhập tên ngắn gọn hơn nhé.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {searchResults.map((artist) => (
                <MediaCard
                  key={artist.id}
                  item={artist}
                  isArtist
                  fullWidth
                  onClick={() => onOpenDetail('artist', artist.id, artist)}
                />
              ))}
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Followed Artists Quick Row */}
          {followedArtists.length > 0 && (
            <section className="space-y-3 cv-auto">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl bg-violet-500/15 border border-violet-400/20 flex items-center justify-center">
                  <Heart className="w-4 h-4 text-[#C4B5FD]" />
                </div>
                <h2 className="text-lg font-bold text-white">Nghệ sĩ bạn đang theo dõi</h2>
              </div>
              <HorizontalCarousel>
                {followedArtists.map((artist) => (
                  <MediaCard
                    key={artist.id}
                    item={artist}
                    isArtist
                    onClick={() => onOpenDetail('artist', artist.id, artist)}
                  />
                ))}
              </HorizontalCarousel>
            </section>
          )}

          {/* Category Tabs */}
          <div className="flex gap-2 overflow-x-auto no-scrollbar">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setCategory(cat.id)}
                className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  category === cat.id ? 'liquid-pill-active' : 'liquid-pill'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Curated Artists Grid */}
          <section className="space-y-4 cv-auto">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center">
                <Crown className="w-4 h-4 text-amber-300" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white">{sectionLabel}</h2>
            </div>

            {loading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {Array.from({ length: 10 }).map((_, i) => (
                  <div key={i} className="h-52 rounded-2xl liquid-glass animate-pulse" />
                ))}
              </div>
            ) : artists.length === 0 ? (
              <div className="p-8 rounded-3xl liquid-glass text-center text-sm text-[#8E93A8]">
                <Users className="w-8 h-8 mx-auto mb-2 text-[#7E8296]" />
                Chưa tải được danh sách nghệ sĩ. Hãy thử lại hoặc dùng ô tìm kiếm phía trên.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {artists.map((artist) => (
                  <MediaCard
                    key={artist.id}
                    item={artist}
                    isArtist
                    fullWidth
                    onClick={() => onOpenDetail('artist', artist.id, artist)}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
