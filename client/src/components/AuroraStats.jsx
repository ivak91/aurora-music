import React, { useMemo } from 'react';
import { Clock, Music2, User, Flame, BarChart3 } from 'lucide-react';

function formatTotalTime(totalSeconds) {
  const safe = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hours > 0) return `${hours} giờ ${mins} phút`;
  if (mins > 0) return `${mins} phút`;
  return `${safe} giây`;
}

export function AuroraStats({ history = [], onPlayTrack, HdImageComponent }) {
  const stats = useMemo(() => {
    const trackMap = new Map();
    const artistMap = new Map();
    let totalSeconds = 0;
    let totalPlays = 0;

    for (const item of history) {
      if (!item) continue;
      const key = item.videoId || item.id;
      const plays = Math.max(1, Number(item.playCount) || 1);
      const trackDur = Number(item.durationSeconds) || 210;
      const listenSec = Number(item.totalListenSeconds) || plays * trackDur;

      totalPlays += plays;
      totalSeconds += listenSec;

      const prevTrack = trackMap.get(key);
      if (prevTrack) {
        prevTrack.playCount += plays;
        prevTrack.listenSeconds += listenSec;
      } else {
        trackMap.set(key, { ...item, playCount: plays, listenSeconds: listenSec });
      }

      const rawArtist = item.artist || item.author || 'Nghệ sĩ ẩn danh';
      const artistName = rawArtist.split(/,|&|\bft\.?\b|\bfeat\.?\b/i)[0].trim() || 'Nghệ sĩ ẩn danh';
      const prevArtist = artistMap.get(artistName);
      if (prevArtist) {
        prevArtist.playCount += plays;
        prevArtist.seconds += listenSec;
      } else {
        artistMap.set(artistName, { name: artistName, playCount: plays, seconds: listenSec });
      }
    }

    const topTracks = Array.from(trackMap.values())
      .sort((a, b) => b.playCount - a.playCount || b.listenSeconds - a.listenSeconds)
      .slice(0, 5);

    const topArtists = Array.from(artistMap.values())
      .sort((a, b) => b.playCount - a.playCount || b.seconds - a.seconds)
      .slice(0, 5);

    return {
      totalPlays,
      uniqueTracks: trackMap.size,
      totalSeconds,
      topTracks,
      topArtists,
    };
  }, [history]);

  if (!history.length) {
    return (
      <div className="p-8 text-center rounded-3xl liquid-glass text-[#9498AC] text-sm space-y-2">
        <BarChart3 className="w-8 h-8 mx-auto text-[#A78BFA]/70" />
        <p>Chưa có dữ liệu lịch sử nghe. Hãy phát vài bài hát để Aurora Stats tổng hợp từ máy của bạn nhé!</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 3 Thẻ tổng quan */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-3xl liquid-glass space-y-1">
          <div className="flex items-center gap-2 text-[#9498AC] text-xs font-medium">
            <Clock className="w-4 h-4 text-[#C4B5FD]" /> Tổng thời gian nghe
          </div>
          <p className="text-2xl font-extrabold text-white tracking-tight">
            {formatTotalTime(stats.totalSeconds)}
          </p>
          <p className="text-[11px] text-[#7E8296]">100% tính trực tiếp từ IndexedDB</p>
        </div>

        <div className="p-5 rounded-3xl liquid-glass space-y-1">
          <div className="flex items-center gap-2 text-[#9498AC] text-xs font-medium">
            <Flame className="w-4 h-4 text-rose-400" /> Tổng lượt phát
          </div>
          <p className="text-2xl font-extrabold text-white tracking-tight">
            {stats.totalPlays} lượt
          </p>
          <p className="text-[11px] text-[#7E8296]">{stats.uniqueTracks} bài hát khác nhau</p>
        </div>

        <div className="p-5 rounded-3xl liquid-glass space-y-1">
          <div className="flex items-center gap-2 text-[#9498AC] text-xs font-medium">
            <User className="w-4 h-4 text-[#93C5FD]" /> Nghệ sĩ nghe nhiều nhất
          </div>
          <p className="text-xl font-extrabold text-white truncate tracking-tight">
            {stats.topArtists[0]?.name || '—'}
          </p>
          <p className="text-[11px] text-[#7E8296]">
            {stats.topArtists[0]
              ? `${stats.topArtists[0].playCount} lượt • ${formatTotalTime(stats.topArtists[0].seconds)}`
              : 'Đang cập nhật'}
          </p>
        </div>
      </div>

      {/* Top 5 Bài hát & Top 5 Nghệ sĩ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-5 rounded-3xl liquid-glass space-y-3.5">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Music2 className="w-4 h-4 text-[#C4B5FD]" /> Top bài hát nghe nhiều nhất
          </h3>
          <div className="space-y-1.5">
            {stats.topTracks.map((track, idx) => (
              <div
                key={track.videoId || track.id}
                onClick={() => onPlayTrack?.(track)}
                className="flex items-center gap-3 p-2.5 rounded-2xl hover:bg-white/[0.06] cursor-pointer transition-colors"
              >
                <span className="w-5 text-center text-xs font-bold text-[#8E93A8]">#{idx + 1}</span>
                <div className="w-10 h-10 rounded-xl overflow-hidden bg-black/40 border border-white/10 flex-shrink-0">
                  {HdImageComponent ? (
                    <HdImageComponent
                      src={track.thumbnail}
                      videoId={track.videoId}
                      alt={track.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img src={track.thumbnail} alt={track.title} className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-white truncate">{track.title}</p>
                  <p className="text-xs text-[#8E93A8] truncate">{track.artist || track.author}</p>
                </div>
                <span className="text-xs font-semibold text-[#C4B5FD] px-2.5 py-1 rounded-full bg-violet-500/15 border border-violet-400/25 flex-shrink-0">
                  {track.playCount} lượt
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-3xl liquid-glass space-y-3.5">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <User className="w-4 h-4 text-[#93C5FD]" /> Top nghệ sĩ yêu thích
          </h3>
          <div className="space-y-3.5">
            {stats.topArtists.map((artist, idx) => {
              const maxPlays = stats.topArtists[0]?.playCount || 1;
              const pct = Math.max(8, Math.round((artist.playCount / maxPlays) * 100));
              return (
                <div key={artist.name} className="space-y-1.5">
                  <div className="flex justify-between gap-2 text-xs">
                    <span className="text-white font-semibold truncate">
                      {idx + 1}. {artist.name}
                    </span>
                    <span className="text-[#9498AC] flex-shrink-0 tabular-nums">
                      {artist.playCount} lượt • {formatTotalTime(artist.seconds)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] via-[#6366F1] to-[#60A5FA]"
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

export default AuroraStats;
