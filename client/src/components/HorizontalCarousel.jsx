import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function HorizontalCarousel({ children, className = '' }) {
  const scrollerRef = useRef(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = scrollerRef.current;
    if (!el) return;

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
    if (ro) ro.observe(el);
    window.addEventListener('resize', updateScrollState);

    const timer = setTimeout(updateScrollState, 150);
    return () => {
      clearTimeout(timer);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [children, updateScrollState]);

  const scrollByStep = (dir) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <div className="relative group/carousel">
      {canLeft && (
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          aria-label="Cuộn sang trái"
          title="Cuộn sang trái"
          className="hidden sm:flex items-center justify-center w-9 h-9 rounded-full liquid-bar border border-white/20 text-white hover:text-[#C4B5FD] hover:border-violet-400/50 hover:scale-105 active:scale-95 transition-all shadow-[0_8px_24px_rgba(0,0,0,0.65)] absolute left-1.5 top-1/2 -translate-y-1/2 z-20"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
      )}

      <div
        ref={scrollerRef}
        onScroll={updateScrollState}
        className={`flex gap-3.5 overflow-x-auto no-scrollbar scroll-smooth pb-2 ${className}`}
      >
        {children}
      </div>

      {canRight && (
        <button
          type="button"
          onClick={() => scrollByStep(1)}
          aria-label="Cuộn sang phải"
          title="Cuộn sang phải"
          className="hidden sm:flex items-center justify-center w-9 h-9 rounded-full liquid-bar border border-white/20 text-white hover:text-[#C4B5FD] hover:border-violet-400/50 hover:scale-105 active:scale-95 transition-all shadow-[0_8px_24px_rgba(0,0,0,0.65)] absolute right-1.5 top-1/2 -translate-y-1/2 z-20"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      )}
    </div>
  );
}
