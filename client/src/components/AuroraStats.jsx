// client/src/components/AuroraStats.jsx
import React, { useMemo } from 'react';
import { Clock, Music2, User, Flame } from 'lucide-react';

function formatTotalTime(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) return `${hours} giờ ${mins} phút`;
  return `${mins} phút`;
}

export function AuroraStats({ history = [], onPlayTrack, HdImageComponent }) {
  const stats = useMemo(() => {
    const trackMap = new Map();
    const artistMap = new Map();
    let totalSeconds = 0;

    for (const item of history) {
      const key = item.videoId || item.id;
      const duration = Number(item.durationSeconds || item.duration || 210);
      totalSeconds += duration;

      const prevTrack = trackMap.get(key);
      if (prevTrack) {
        prevTrack.playCount += 1;
      } else {
        trackMap.set(key, { ...item, playCount: 1 });
      }

      const artistName = (item.artist || item.author || 'Nghệ sĩ ẩn danh').split(',')[0].trim();
      const prevArtist = artistMap.get(artistName);
      if (prevArtist) {
        prevArtist.playCount += 1;
        prevArtist.seconds += duration;
      } else {
        artistMap.set(artistName, { name: artistName, playCount: 1, seconds: duration });
      }
    }

    const topTracks = Array.from(trackMap.values())
      .sort((a, b) => b.playCount - a.playCount)
      .slice(0, 5);

    const topArtists = Array.from(artistMap.values())
      .sort((a, b) => b.playCount - a.playCount)
      .slice(0, 5);

    return {
      totalPlays: history.length,
      totalSeconds,
      topTracks,
      topArtists,
    };
  }, [history]);

  if (!history.length) {
    return (
      <div className="p-8 text-center rounded-2xl bg-[#12121A]/70 border border-white/10 text-white/50 text-sm">
        Chưa có dữ liệu lịch sử nghe. Hãy phát vài bài hát để Aurora Stats tổng hợp nhé!
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-[#12121A]/80 border border-white/10 backdrop-blur-md">
          <div className="flex items-center gap-2 text-white/50 text-xs mb-1">
            <Clock size={14} className="text-[#A78BFA]" /> Tổng thời gian nghe
          </div>
          <p className="text-2xl font-bold text-white">{formatTotalTime(stats.totalSeconds)}</p>
        </div>

        <div className="p-4 rounded-2xl bg-[#12121A]/80 border border-white/10 backdrop-blur-md">
          <div className="flex items-center gap-2 text-white/50 text-xs mb-1">
            <Flame size={14} className="text-rose-400" /> Tổng lượt phát
          </div>
          <p className="text-2xl font-bold text-white">{stats.totalPlays} lượt</p>
        </div>

        <div className="p-4 rounded-2xl bg-[#12121A]/80 border border-white/10 backdrop-blur-md">
          <div className="flex items-center gap-2 text-white/50 text-xs mb-1">
            <User size={14} className="text-sky-400" /> Nghệ sĩ nghe nhiều nhất
          </div>
          <p className="text-lg font-bold text-white truncate">
            {stats.topArtists[0]?.name || '—'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-5 rounded-2xl bg-[#12121A]/80 border border-white/10 backdrop-blur-md space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Music2 size={16} className="text-[#A78BFA]" /> Top bài hát nghe nhiều nhất
          </h3>
          <div className="space-y-2">
            {stats.topTracks.map((track, idx) => (
              <div
                key={track.videoId || track.id}
                onClick={() => onPlayTrack?.(track)}
                className="flex items-center gap-3 p-2 rounded-xl hover:bg-white/5 cursor-pointer transition"
              >
                <span className="w-5 text-center text-xs font-bold text-white/40">#{idx + 1}</span>
                {HdImageComponent ? (
                  <HdImageComponent src={track.thumbnail} alt={track.title} className="w-10 h-10 rounded-lg object-cover" />
                ) : (
                  <img src={track.thumbnail} alt={track.title} className="w-10 h-10 rounded-lg object-cover" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-white truncate">{track.title}</p>
                  <p className="text-xs text-white/50 truncate">{track.artist || track.author}</p>
                </div>
                <span className="text-xs font-semibold text-[#A78BFA] px-2 py-0.5 rounded-full bg-[#A78BFA]/10">
                  {track.playCount} lượt
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#12121A]/80 border border-white/10 backdrop-blur-md space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <User size={16} className="text-sky-400" /> Top nghệ sĩ yêu thích
          </h3>
          <div className="space-y-3">
            {stats.topArtists.map((artist, idx) => {
              const maxPlays = stats.topArtists[0]?.playCount || 1;
              const pct = Math.round((artist.playCount / maxPlays) * 100);
              return (
                <div key={artist.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-white font-medium">
                      {idx + 1}. {artist.name}
                    </span>
                    <span className="text-white/50">
                      {artist.playCount} lượt · {formatTotalTime(artist.seconds)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#A78BFA] to-sky-400"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
