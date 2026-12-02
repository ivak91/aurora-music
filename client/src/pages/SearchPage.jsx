import React, { useEffect, useState } from 'react';
import { Search as SearchIcon, X, Clock } from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { useLibraryStore } from '../stores/useLibraryStore';
import TrackRow from '../components/TrackRow';
import MediaCard from '../components/MediaCard';

const FILTERS = [
  { id: 'songs', label: 'Bài hát' },
  { id: 'remix', label: 'Remix / DJ' },
  { id: 'podcast', label: 'Podcast' },
  { id: 'artists', label: 'Nghệ sĩ' },
  { id: 'albums', label: 'Album' },
  { id: 'playlists', label: 'Playlist' },
];

const QUICK_TAGS = [
  'RPT MCK',
  'Sơn Tùng M-TP',
  'HIEUTHUHAI',
  'Vinahouse Remix 2026',
  'TikTok Remix Việt Nam',
  'Rap Việt',
  'Đen Vâu',
  'SOOBIN',
];

export default function SearchPage({ onOpenDetail, onAddToPlaylist }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('songs');
  const [suggestions, setSuggestions] = useState([]);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);

  const searchHistory = useLibraryStore((s) => s.searchHistory);
  const addSearchHistory = useLibraryStore((s) => s.addSearchHistory);
  const removeSearchHistory = useLibraryStore((s) => s.removeSearchHistory);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      const [items, sugg] = await Promise.all([
        musicProvider.search(q, filter),
        musicProvider.getSuggestions(q),
      ]);
      setResults(items);
      setSuggestions(sugg);
      setLoading(false);
      addSearchHistory(q);
    }, 450);

    return () => clearTimeout(timer);
  }, [query, filter]);

  return (
    <div className="space-y-6 pb-10">
      <div className="relative">
        <SearchIcon className="w-5 h-5 text-[#7E8296] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm bài hát, nghệ sĩ, album, nhạc remix..."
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

      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`px-4 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${
              filter === f.id ? 'liquid-pill-active' : 'liquid-pill'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {!query.trim() && (
        <div className="space-y-6">
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8E93A8]">Khám phá nhanh</h3>
            <div className="flex flex-wrap gap-2">
              {QUICK_TAGS.map((tag) => (
                <button
                  key={tag}
                  onClick={() => setQuery(tag)}
                  className="px-3.5 py-2 rounded-2xl liquid-pill text-xs text-[#E4E6EE]"
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          {searchHistory.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8E93A8]">Tìm kiếm gần đây</h3>
              <div className="p-2 rounded-3xl liquid-glass space-y-0.5">
                {searchHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-2.5 rounded-2xl hover:bg-white/[0.05] transition-colors"
                  >
                    <button
                      onClick={() => setQuery(item.query)}
                      className="flex items-center gap-3 text-sm text-[#E4E6EE] hover:text-white flex-1 text-left"
                    >
                      <Clock className="w-4 h-4 text-[#7E8296]" />
                      {item.query}
                    </button>
                    <button
                      onClick={() => removeSearchHistory(item.id)}
                      className="p-1.5 rounded-xl text-[#7E8296] hover:text-white hover:bg-white/[0.08]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {query.trim() && suggestions.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {suggestions.map((s) => (
            <button
              key={s}
              onClick={() => setQuery(s)}
              className="px-3 py-1.5 rounded-full liquid-pill text-xs whitespace-nowrap"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-14 rounded-2xl liquid-glass animate-pulse" />
          ))}
        </div>
      )}

      {!loading && query.trim() && results.length === 0 && (
        <p className="text-center text-sm text-[#8E93A8] py-10">Không tìm thấy kết quả phù hợp.</p>
      )}

      {!loading && results.length > 0 && (filter === 'songs' || filter === 'remix' || filter === 'podcast') && (
        <div className="p-2 sm:p-3 rounded-3xl liquid-glass space-y-1">
          {results.map((track, i) => (
            <TrackRow
              key={track.id}
              track={track}
              index={i}
              list={results}
              onAddToPlaylist={onAddToPlaylist}
              openFullScreenOnPlay
            />
          ))}
        </div>
      )}

      {!loading && results.length > 0 && (filter === 'artists' || filter === 'albums' || filter === 'playlists') && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {results.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              isArtist={filter === 'artists'}
              onClick={() =>
                onOpenDetail(filter === 'artists' ? 'artist' : filter === 'albums' ? 'album' : 'playlist', item.id, item)
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
