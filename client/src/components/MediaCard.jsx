import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { getHighResThumbnail } from '../utils/format';

export default function MediaCard({ item, onClick, isArtist = false, fullWidth = false }) {
  const hdThumb = getHighResThumbnail(item.thumbnail);
  const [src, setSrc] = useState(hdThumb);

  React.useEffect(() => {
    setSrc(getHighResThumbnail(item.thumbnail));
  }, [item.thumbnail]);

  return (
    <button
      onClick={onClick}
      className={`group text-left p-3 rounded-2xl liquid-card ${
        fullWidth ? 'w-full' : 'flex-shrink-0 w-40 sm:w-44'
      }`}
    >
      <div
        className={`relative w-full aspect-square mb-3 overflow-hidden bg-black/40 border border-white/[0.08] ${
          isArtist ? 'rounded-full' : 'rounded-xl'
        }`}
      >
        {src ? (
          <img
            src={src}
            alt={item.title || item.name}
            loading="lazy"
            onError={() => {
              if (src !== item.thumbnail) setSrc(item.thumbnail || '');
            }}
            className="w-full h-full object-cover group-hover:scale-[1.06] transition-transform duration-500 ease-out"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-violet-600/35 to-blue-600/35" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
        <div className="absolute right-2 bottom-2 w-10 h-10 rounded-full liquid-btn-primary flex items-center justify-center opacity-0 translate-y-2 scale-90 group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100 transition-all duration-300">
          <Play className="w-4 h-4 fill-current ml-0.5" />
        </div>
      </div>
      <div className={`font-semibold text-sm text-[#F4F5F8] truncate group-hover:text-white transition-colors ${isArtist ? 'text-center' : ''}`}>
        {item.title || item.name}
      </div>
      <div className={`text-xs text-[#8E93A8] truncate mt-0.5 ${isArtist ? 'text-center' : ''}`}>
        {item.artist || item.author || item.category || item.subscribers || item.year || (isArtist ? 'Nghệ sĩ' : '')}
      </div>
    </button>
  );
}
