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

    const t1 = setTimeout(updateScrollState, 120);
    const t2 = setTimeout(updateScrollState, 500);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [children, updateScrollState]);

  const scrollByStep = (dir) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(260, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <div className="relative">
      {canLeft && (
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          aria-label="Cuộn sang trái"
          title="Cuộn sang trái"
          className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-[#131522]/95 hover:bg-violet-600 text-white border-2 border-violet-400/75 hover:border-white shadow-[0_8px_26px_rgba(0,0,0,0.85),0_0_18px_rgba(139,92,246,0.45)] hover:scale-110 active:scale-95 transition-all absolute left-2 top-[42%] -translate-y-1/2 z-30 backdrop-blur-md"
        >
          <ChevronLeft className="w-6 h-6 stroke-[2.6]" />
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
          className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-[#131522]/95 hover:bg-violet-600 text-white border-2 border-violet-400/75 hover:border-white shadow-[0_8px_26px_rgba(0,0,0,0.85),0_0_18px_rgba(139,92,246,0.45)] hover:scale-110 active:scale-95 transition-all absolute right-2 top-[42%] -translate-y-1/2 z-30 backdrop-blur-md"
        >
          <ChevronRight className="w-6 h-6 stroke-[2.6]" />
        </button>
      )}
    </div>
  );
}
