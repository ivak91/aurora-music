import React from 'react';
import { Play } from 'lucide-react';

export default function MediaCard({ item, onClick, isArtist = false }) {
  return (
    <button
      onClick={onClick}
      className="group flex-shrink-0 w-40 sm:w-44 text-left p-3 rounded-2xl bg-[#15151D]/80 hover:bg-[#1E1E2A] border border-white/5 transition-all"
    >
      <div className={`relative w-full aspect-square mb-3 overflow-hidden bg-white/5 ${isArtist ? 'rounded-full' : 'rounded-xl'}`}>
        {item.thumbnail ? (
          <img
            src={item.thumbnail}
            alt={item.title || item.name}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#A78BFA]/40 to-[#60A5FA]/40" />
        )}
        <div className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[#A78BFA] text-[#09090D] flex items-center justify-center shadow-lg opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
          <Play className="w-5 h-5 fill-current ml-0.5" />
        </div>
      </div>
      <div className="font-semibold text-sm text-white truncate">{item.title || item.name}</div>
      <div className="text-xs text-[#A1A1AA] truncate mt-0.5">
        {item.artist || item.author || item.year || item.subscribers || (isArtist ? 'Nghệ sĩ' : '')}
      </div>
    </button>
  );
}
