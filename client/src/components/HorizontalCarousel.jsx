import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function HorizontalCarousel({ children, className = '' }) {
  const scrollerRef = useRef(null);
  const rafRef = useRef(0);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const nextLeft = el.scrollLeft > 4;
    const nextRight = maxScroll - el.scrollLeft > 4;
    setCanLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setCanRight((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  const scheduleUpdate = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      updateScrollState();
    });
  }, [updateScrollState]);

  useEffect(() => {
    updateScrollState();
    const el = scrollerRef.current;
    if (!el) return;

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleUpdate) : null;
    if (ro) ro.observe(el);
    window.addEventListener('resize', scheduleUpdate, { passive: true });

    const t1 = setTimeout(updateScrollState, 160);
    return () => {
      clearTimeout(t1);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      if (ro) ro.disconnect();
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, [children, updateScrollState, scheduleUpdate]);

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
          className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-[#131522]/95 hover:bg-violet-600 text-white border-2 border-violet-400/75 hover:border-white shadow-[0_8px_24px_rgba(0,0,0,0.8),0_0_16px_rgba(139,92,246,0.4)] hover:scale-105 active:scale-95 transition-transform transform-gpu absolute left-2 top-[42%] -translate-y-1/2 z-30"
        >
          <ChevronLeft className="w-6 h-6 stroke-[2.6]" />
        </button>
      )}

      <div
        ref={scrollerRef}
        onScroll={scheduleUpdate}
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
          className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-[#131522]/95 hover:bg-violet-600 text-white border-2 border-violet-400/75 hover:border-white shadow-[0_8px_24px_rgba(0,0,0,0.8),0_0_16px_rgba(139,92,246,0.4)] hover:scale-105 active:scale-95 transition-transform transform-gpu absolute right-2 top-[42%] -translate-y-1/2 z-30"
        >
          <ChevronRight className="w-6 h-6 stroke-[2.6]" />
        </button>
      )}
    </div>
  );
}
