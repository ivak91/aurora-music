// client/src/hooks/usePlaylistQueue.js
import { useState, useRef, useCallback } from 'react';

/**
 * Quản lý hàng đợi phát trọn vẹn 100% playlist, triệt tiêu lỗi lặp lại 1-2 bài.
 * Dùng Ref song song State để callback YouTube IFrame không bao giờ bị Stale Closure.
 */
export function usePlaylistQueue(initialTracks = []) {
  const [queue, setQueueState] = useState(initialTracks);
  const [currentIndex, setCurrentIndexState] = useState(0);
  const [isShuffle, setIsShuffleState] = useState(false);
  const [repeatMode, setRepeatModeState] = useState('off'); // 'off' | 'all' | 'one'

  const originalQueueRef = useRef(initialTracks);
  const queueRef = useRef(initialTracks);
  const currentIndexRef = useRef(0);
  const repeatModeRef = useRef('off');
  const transitionLockRef = useRef(false);

  const setQueue = useCallback((tracks, startIndex = 0) => {
    const safeTracks = Array.isArray(tracks) ? [...tracks] : [];
    const safeIdx = Math.max(0, Math.min(startIndex, Math.max(0, safeTracks.length - 1)));

    originalQueueRef.current = safeTracks;
    queueRef.current = safeTracks;
    currentIndexRef.current = safeIdx;
    transitionLockRef.current = false;

    setQueueState(safeTracks);
    setCurrentIndexState(safeIdx);
    setIsShuffleState(false);
  }, []);

  const setCurrentIndex = useCallback((idx) => {
    const list = queueRef.current;
    if (!list.length) return null;
    const safeIdx = Math.max(0, Math.min(idx, list.length - 1));
    currentIndexRef.current = safeIdx;
    setCurrentIndexState(safeIdx);
    return list[safeIdx];
  }, []);

  const setRepeatMode = useCallback((mode) => {
    repeatModeRef.current = mode;
    setRepeatModeState(mode);
  }, []);

  /** Trộn bài Fisher-Yates: giữ bài đang phát ở đầu, phát hết 100% các bài còn lại không lặp */
  const toggleShuffle = useCallback(() => {
    setIsShuffleState((prev) => {
      const nextShuffle = !prev;
      const currentTrack = queueRef.current[currentIndexRef.current];

      if (nextShuffle) {
        const rest = originalQueueRef.current.filter(
          (t) => (t.videoId || t.id) !== (currentTrack?.videoId || currentTrack?.id)
        );
        for (let i = rest.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [rest[i], rest[j]] = [rest[j], rest[i]];
        }
        const shuffled = currentTrack ? [currentTrack, ...rest] : rest;
        queueRef.current = shuffled;
        currentIndexRef.current = 0;
        setQueueState(shuffled);
        setCurrentIndexState(0);
      } else {
        const orig = [...originalQueueRef.current];
        const origIdx = currentTrack
          ? orig.findIndex((t) => (t.videoId || t.id) === (currentTrack.videoId || currentTrack.id))
          : 0;
        const safeIdx = origIdx >= 0 ? origIdx : 0;
        queueRef.current = orig;
        currentIndexRef.current = safeIdx;
        setQueueState(orig);
        setCurrentIndexState(safeIdx);
      }
      return nextShuffle;
    });
  }, []);

  /** Xem trước bài kế tiếp để nạp sẵn vào Deck B */
  const peekNextTrack = useCallback(() => {
    const list = queueRef.current;
    const idx = currentIndexRef.current;
    const mode = repeatModeRef.current;

    if (!list.length) return null;
    if (mode === 'one') return { track: list[idx], index: idx };
    if (idx + 1 < list.length) return { track: list[idx + 1], index: idx + 1 };
    if (mode === 'all') return { track: list[0], index: 0 };
    return null;
  }, []);

  /** Chuyển sang bài kế tiếp an toàn (chống bắn đúp sự kiện ENDED) */
  const advanceNext = useCallback((isManual = false) => {
    if (!isManual && transitionLockRef.current) return null;

    const next = peekNextTrack();
    if (!next) return null;

    transitionLockRef.current = true;
    currentIndexRef.current = next.index;
    setCurrentIndexState(next.index);

    setTimeout(() => {
      transitionLockRef.current = false;
    }, 1500);

    return next.track;
  }, [peekNextTrack]);

  /** Lùi về bài trước */
  const stepPrev = useCallback(() => {
    const list = queueRef.current;
    if (!list.length) return null;
    const prevIdx = currentIndexRef.current > 0 ? currentIndexRef.current - 1 : 0;
    currentIndexRef.current = prevIdx;
    setCurrentIndexState(prevIdx);
    return list[prevIdx];
  }, []);

  const currentTrack = queue[currentIndex] || null;

  return {
    queue,
    currentIndex,
    currentTrack,
    isShuffle,
    repeatMode,
    queueRef,
    currentIndexRef,
    setQueue,
    setCurrentIndex,
    setRepeatMode,
    toggleShuffle,
    peekNextTrack,
    advanceNext,
    stepPrev,
  };
}
