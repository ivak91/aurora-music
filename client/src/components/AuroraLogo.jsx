import React, { useState } from 'react';

export default function AuroraLogo({ size = 44, showText = false, centered = false, className = '' }) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      className={`select-none ${
        centered
          ? 'flex flex-col items-center justify-center text-center gap-2'
          : 'inline-flex items-center gap-3'
      } ${className}`}
    >
      <div
        style={{ width: size, height: size }}
        className="relative flex-shrink-0 rounded-2xl overflow-hidden bg-[#1D1F2A] shadow-[0_8px_24px_rgba(139,92,246,0.42)] border border-purple-300/30 transition-transform duration-200 hover:scale-105"
      >
        {!imgFailed ? (
          <img
            src="/logo-aurora.png"
            alt="Aurora Music"
            width={size}
            height={size}
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center block"
            draggable={false}
          />
        ) : (
          <img
            src="/favicon.svg"
            alt="Aurora Music"
            width={size}
            height={size}
            className="w-full h-full object-cover object-center block"
            draggable={false}
          />
        )}
      </div>

      {showText && (
        <div className={centered ? 'space-y-0.5' : ''}>
          <div className="font-extrabold text-base tracking-tight text-white leading-tight">
            Aurora Music
          </div>
          <div className="text-[10px] font-medium text-[#D8B4FE] tracking-widest uppercase">
            Liquid Glass
          </div>
        </div>
      )}
    </div>
  );
}
