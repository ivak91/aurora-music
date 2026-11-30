import React, { useId } from 'react';

export default function AuroraLogo({ size = 40, showText = false, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `aurora_bg_${uid}`;
  const waveId = `aurora_wave_${uid}`;
  const glowId = `aurora_glow_${uid}`;

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <div
        style={{ width: size, height: size }}
        className="relative flex-shrink-0 rounded-2xl overflow-hidden shadow-[0_8px_24px_rgba(124,58,237,0.42)] border border-white/25"
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={bgId} x1="4" y1="2" x2="60" y2="62" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#8B5CF6" />
              <stop offset="52%" stopColor="#4F46E5" />
              <stop offset="100%" stopColor="#0EA5E9" />
            </linearGradient>
            <linearGradient id={waveId} x1="12" y1="46" x2="52" y2="16" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#67E8F9" />
              <stop offset="50%" stopColor="#F5F3FF" />
              <stop offset="100%" stopColor="#F0ABFC" />
            </linearGradient>
            <radialGradient id={glowId} cx="0.28" cy="0.22" r="0.75">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.38" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Obsidian-violet-cyan liquid glass base */}
          <rect width="64" height="64" rx="18" fill={`url(#${bgId})`} />
          <rect width="64" height="64" rx="18" fill={`url(#${glowId})`} />

          {/* Flowing Aurora ribbon curve */}
          <path
            d="M11 43C18 33 25 46 33 34C41 22 47 28 54 19"
            stroke={`url(#${waveId})`}
            strokeWidth="4.2"
            strokeLinecap="round"
            opacity="0.92"
          />

          {/* Equalizer sound bars integrated into Aurora silhouette */}
          <rect x="19" y="29" width="3.8" height="14" rx="1.9" fill="#FFFFFF" opacity="0.9" />
          <rect x="26" y="21" width="3.8" height="24" rx="1.9" fill="#FFFFFF" />
          <rect x="33" y="16" width="3.8" height="31" rx="1.9" fill="#E0F2FE" />
          <rect x="40" y="23" width="3.8" height="20" rx="1.9" fill="#FFFFFF" opacity="0.95" />
          <rect x="47" y="28" width="3.8" height="13" rx="1.9" fill="#BAE6FD" opacity="0.88" />
        </svg>
      </div>

      {showText && (
        <div>
          <div className="font-extrabold text-base tracking-tight text-white leading-tight flex items-center gap-1.5">
            <span>Aurora Music</span>
          </div>
          <div className="text-[10px] font-medium text-[#A5B4FC] tracking-wider uppercase">
            Liquid Glass
          </div>
        </div>
      )}
    </div>
  );
}
