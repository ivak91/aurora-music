import React, { useId } from 'react';

export default function AuroraLogo({ size = 40, showText = false, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `aurora_a_bg_${uid}`;
  const glowId = `aurora_a_glow_${uid}`;
  const letterId = `aurora_a_letter_${uid}`;
  const barId = `aurora_a_bar_${uid}`;

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <div
        style={{ width: size, height: size }}
        className="relative flex-shrink-0 rounded-2xl overflow-hidden shadow-[0_8px_26px_rgba(139,92,246,0.48)] border border-purple-300/30"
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
              <stop offset="0%" stopColor="#A855F7" />
              <stop offset="48%" stopColor="#7C3AED" />
              <stop offset="100%" stopColor="#3B0764" />
            </linearGradient>
            <radialGradient id={glowId} cx="0.3" cy="0.22" r="0.78">
              <stop offset="0%" stopColor="#F5D0FE" stopOpacity="0.42" />
              <stop offset="55%" stopColor="#C084FC" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#1E1B4B" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={letterId} x1="16" y1="14" x2="48" y2="52" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="55%" stopColor="#F3E8FF" />
              <stop offset="100%" stopColor="#D8B4FE" />
            </linearGradient>
            <linearGradient id={barId} x1="18" y1="38" x2="46" y2="38" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#E879F9" />
              <stop offset="50%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#C084FC" />
            </linearGradient>
          </defs>

          {/* Deep Royal Purple Liquid Glass Canvas */}
          <rect width="64" height="64" rx="18" fill={`url(#${bgId})`} />
          <rect width="64" height="64" rx="18" fill={`url(#${glowId})`} />

          {/* Subtle orbital purple ring */}
          <circle
            cx="32"
            cy="33"
            r="22"
            stroke="#E9D5FF"
            strokeOpacity="0.16"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />

          {/* Bold Geometric "A" Monogram */}
          <path
            d="M32 13L16.5 49.5H23.6L32 28.8L40.4 49.5H47.5L32 13Z"
            fill={`url(#${letterId})`}
          />

          {/* Sound-wave crossbar forming the horizontal bar of "A" */}
          <path
            d="M21.5 39.5C25.5 36.2 28.5 42.8 32 39.5C35.5 36.2 38.5 42.8 42.5 39.5"
            stroke={`url(#${barId})`}
            strokeWidth="3.6"
            strokeLinecap="round"
          />

          {/* Center apex accent dot */}
          <circle cx="32" cy="19.5" r="2.1" fill="#F0ABFC" />
        </svg>
      </div>

      {showText && (
        <div>
          <div className="font-extrabold text-base tracking-tight text-white leading-tight">
            Aurora Music
          </div>
          <div className="text-[10px] font-medium text-[#D8B4FE] tracking-wider uppercase">
            Liquid Glass
          </div>
        </div>
      )}
    </div>
  );
}
