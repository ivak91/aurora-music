import React from 'react';

export default function AuroraLogo({ centered = true, compact = false, className = '' }) {
  return (
    <div
      className={`select-none ${
        centered
          ? 'flex items-center justify-center text-center'
          : 'inline-flex items-center'
      } ${className}`}
    >
      <span
        className={`font-black tracking-tight leading-none bg-gradient-to-r from-white via-[#F3E8FF] to-[#C084FC] bg-clip-text text-transparent drop-shadow-[0_2px_14px_rgba(168,85,247,0.38)] ${
          compact ? 'text-[22px]' : 'text-[28px]'
        }`}
      >
        Aurora Music
      </span>
    </div>
  );
}
