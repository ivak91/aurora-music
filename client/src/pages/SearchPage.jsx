import React, { useEffect, useState } from 'react';
import { Search as SearchIcon, X, Clock } from 'lucide-react';
import { musicProvider } from '../providers/musicProvider';
import { useLibraryStore } from '../stores/useLibraryStore';
import TrackRow from '../components/TrackRow';
import MediaCard from '../components/MediaCard';

const FILTERS = [
  { id: 'songs', label: 'Bài hát' },
  { id: 'remix', label: 'Remix / DJ' },
  { id: 'artists', label: 'Nghệ sĩ' },
  { id: 'albums', label: 'Album' },
  { id: 'playlists', label: 'Playlist' },
];

const QUICK_TAGS = [
  'Sơn Tùng M-TP',
  'HIEUTHUHAI',
  'Vinahouse Remix 2026',
  'TikTok Remix Việt Nam',
  'Rap Việt',
  'Đen Vâu',
  'SOOBIN',
  'Bolero hay nhất',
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
        <SearchIcon className="w-5 h-5 text-[#A1A1AA] absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm bài hát, nghệ sĩ, album, nhạc remix..."
          className="w-full pl-12 pr-10 py-3.5 rounded-2xl bg-[#15151D] border border-white/10 text-sm focus:outline-none focus:border-[#A78BFA]"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#A1A1AA] hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`px-4 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
              filter === f.id
                ? 'bg-[#A78BFA] text-[#09090D]'
                : 'bg-[#15151D] text-[#A1A1AA] hover:text-white border border-white/10'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {!query.trim() && (
        <div className="space-y-6">
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-[#A1A1AA]">Khám phá nhanh</h3>
            <div className="flex flex-wrap gap-2">
              {QUICK_TAGS.map((tag) => (
                <button
                  key={tag}
                  onClick={() => setQuery(tag)}
                  className="px-3.5 py-2 rounded-xl bg-[#15151D] hover:bg-white/10 border border-white/5 text-xs text-white"
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          {searchHistory.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-[#A1A1AA]">Tìm kiếm gần đây</h3>
              {searchHistory.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-2.5 rounded-xl hover:bg-white/5"
                >
                  <button
                    onClick={() => setQuery(item.query)}
                    className="flex items-center gap-3 text-sm text-white flex-1 text-left"
                  >
                    <Clock className="w-4 h-4 text-[#A1A1AA]" />
                    {item.query}
                  </button>
                  <button
                    onClick={() => removeSearchHistory(item.id)}
                    className="p-1 text-[#A1A1AA] hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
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
              className="px-3 py-1 rounded-full bg-white/5 hover:bg-white/10 text-xs text-[#A1A1AA] whitespace-nowrap"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-14 rounded-xl bg-white/5 animate-pulse" />
          ))}
        </div>
      )}

      {!loading && query.trim() && results.length === 0 && (
        <p className="text-center text-sm text-[#A1A1AA] py-10">Không tìm thấy kết quả phù hợp.</p>
      )}

      {!loading && results.length > 0 && (filter === 'songs' || filter === 'remix') && (
        <div className="space-y-1">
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
