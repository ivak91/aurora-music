import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  Shuffle,
  Repeat,
  Mic2,
  ListMusic,
  Disc3,
  Trash2,
  RefreshCw,
  Sparkles,
  Image as ImageIcon,
  Moon,
  UserRound,
  Leaf,
  Gauge,
  FastForward,
  Crosshair,
  RotateCcw,
  Layers,
} from 'lucide-react';
import { AUTO_DJ_MODES, usePlayerStore } from '../stores/usePlayerStore';
import { useProgressStore } from '../stores/useProgressStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { musicProvider } from '../providers/musicProvider';
import { extractPlainLyricsFromLrc, formatTime, getHighResThumbnail, inspectIntroAndLyricFit, isLetterboxedYtThumb, parseLrc, validateSyncedLyrics } from '../utils/format';
import HdImage from './HdImage';

const SPECTRUM_BARS = [
  { h: 14, dur: '0.92s', delay: '0.00s' },
  { h: 24, dur: '0.78s', delay: '0.12s' },
  { h: 32, dur: '1.05s', delay: '0.24s' },
  { h: 20, dur: '0.84s', delay: '0.08s' },
  { h: 38, dur: '0.95s', delay: '0.32s' },
  { h: 28, dur: '0.74s', delay: '0.18s' },
  { h: 42, dur: '1.12s', delay: '0.04s' },
  { h: 30, dur: '0.82s', delay: '0.26s' },
  { h: 44, dur: '0.96s', delay: '0.14s' },
  { h: 26, dur: '0.76s', delay: '0.36s' },
  { h: 36, dur: '1.02s', delay: '0.20s' },
  { h: 46, dur: '0.88s', delay: '0.06s' },
  { h: 34, dur: '0.98s', delay: '0.28s' },
  { h: 42, dur: '0.80s', delay: '0.16s' },
  { h: 26, dur: '1.08s', delay: '0.34s' },
  { h: 38, dur: '0.86s', delay: '0.10s' },
  { h: 30, dur: '0.94s', delay: '0.22s' },
  { h: 22, dur: '0.79s', delay: '0.30s' },
  { h: 32, dur: '1.04s', delay: '0.05s' },
  { h: 18, dur: '0.90s', delay: '0.19s' },
];

const BACKDROP_MODES = [
  { id: 'sharp', label: 'Nền rõ nét', icon: ImageIcon },
  { id: 'vivid', label: 'Sống động', icon: Sparkles },
  { id: 'minimal', label: 'Tối sâu', icon: Moon },
];

const LYRIC_SYNC_MAP_KEY = 'aurora_lyric_sync_map_v1';

function readLyricSyncPref(trackKey) {
  if (!trackKey) return { offset: 0, candidateIdx: 0 };
  try {
    const map = JSON.parse(localStorage.getItem(LYRIC_SYNC_MAP_KEY) || '{}');
    const entry = map?.[trackKey];
    if (entry && typeof entry === 'object') {
      return {
        offset: Number.isFinite(entry.offset) ? entry.offset : 0,
        candidateIdx: Number.isInteger(entry.candidateIdx) ? Math.max(0, entry.candidateIdx) : 0,
      };
    }
  } catch {}
  return { offset: 0, candidateIdx: 0 };
}

function saveLyricSyncPref(trackKey, patch) {
  if (!trackKey) return;
  try {
    const map = JSON.parse(localStorage.getItem(LYRIC_SYNC_MAP_KEY) || '{}');
    const prev = map?.[trackKey] || { offset: 0, candidateIdx: 0 };
    const next = { ...prev, ...patch, updatedAt: Date.now() };
    if (Math.abs(next.offset || 0) < 0.05 && (next.candidateIdx || 0) === 0) {
      delete map[trackKey];
    } else {
      map[trackKey] = next;
    }
    // Keep max 200 entries so localStorage stays tiny
    const keys = Object.keys(map);
    if (keys.length > 200) {
      keys
        .sort((a, b) => (map[a]?.updatedAt || 0) - (map[b]?.updatedAt || 0))
        .slice(0, keys.length - 200)
        .forEach((k) => delete map[k]);
    }
    localStorage.setItem(LYRIC_SYNC_MAP_KEY, JSON.stringify(map));
  } catch {}
}

export default function FullScreenPlayer({ onOpenArtist }) {
  const isFullScreen = usePlayerStore((s) => s.isFullScreen);
  const fullScreenTab = usePlayerStore((s) => s.fullScreenTab);
  const setFullScreen = usePlayerStore((s) => s.setFullScreen);
  const setFullScreenTab = usePlayerStore((s) => s.setFullScreenTab);
  const setAfkMode = usePlayerStore((s) => s.setAfkMode);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isBuffering = usePlayerStore((s) => s.isBuffering);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const djMixMode = usePlayerStore((s) => s.djMixMode);
  const djMixEnabled = usePlayerStore((s) => s.djMixEnabled);
  const djMixDuration = usePlayerStore((s) => s.djMixDuration);
  const isCrossfading = usePlayerStore((s) => s.isCrossfading);
  const slideDirection = usePlayerStore((s) => s.slideDirection);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const playerError = usePlayerStore((s) => s.playerError);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const cycleDjMixMode = usePlayerStore((s) => s.cycleDjMixMode);
  const fadeToNextTrack = usePlayerStore((s) => s.fadeToNextTrack);
  const reloadCurrentTrack = usePlayerStore((s) => s.reloadCurrentTrack);
  const smartAudioPriority = usePlayerStore((s) => s.smartAudioPriority);
  const hideMismatchedLyrics = usePlayerStore((s) => s.hideMismatchedLyrics);
  const applyAudioSwapToCurrentTrack = usePlayerStore((s) => s.applyAudioSwapToCurrentTrack);
  const cyclePlaybackRate = usePlayerStore((s) => s.cyclePlaybackRate);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);

  const currentTime = useProgressStore((s) => s.currentTime);
  const duration = useProgressStore((s) => s.duration);
  const isFav = useLibraryStore((s) => currentTrack && s.favorites.some((f) => f.id === currentTrack.id));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const [lyricsData, setLyricsData] = useState(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [backdropMode, setBackdropMode] = useState(
    () => localStorage.getItem('aurora_backdrop_mode_v2') || 'sharp'
  );
  const [artSrc, setArtSrc] = useState('');
  const activeLineRef = useRef(null);
  const lyricsContainerRef = useRef(null);

  useEffect(() => {
    if (!currentTrack?.thumbnail && !currentTrack?.videoId) {
      setArtSrc('');
      return;
    }
    setArtSrc(getHighResThumbnail(currentTrack.thumbnail, currentTrack.videoId));
  }, [currentTrack?.id, currentTrack?.thumbnail, currentTrack?.videoId]);

  const cycleBackdrop = () => {
    const idx = BACKDROP_MODES.findIndex((m) => m.id === backdropMode);
    const next = BACKDROP_MODES[(idx + 1) % BACKDROP_MODES.length].id;
    setBackdropMode(next);
    localStorage.setItem('aurora_backdrop_mode_v2', next);
  };

  const [activeLineIndex, setActiveLineIndex] = useState(-1);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [savedTrackOffset, setSavedTrackOffset] = useState(0);
  const [tapSyncMode, setTapSyncMode] = useState(false);
  const lyricsFetchedDurRef = useRef({ trackId: null, dur: 0 });
  const trackSyncKey = currentTrack?.videoId || currentTrack?.id || '';

  // Khôi phục cấu hình khớp lời riêng (nếu bài này từng được khớp 1 chạm hoặc đổi bản lời)
  useEffect(() => {
    const pref = readLyricSyncPref(trackSyncKey);
    setSavedTrackOffset(pref.offset || 0);
    setCandidateIdx(pref.candidateIdx || 0);
    setTapSyncMode(false);
  }, [trackSyncKey]);

  const loadLyrics = useCallback((track, actualDuration = 0) => {
    if (!track?.id) return;
    let cancelled = false;
    setLyricsLoading(true);
    setLyricsData(null);
    setActiveLineIndex(-1);
    const resolvedDur = Math.round(actualDuration || track.durationSeconds || 0);
    lyricsFetchedDurRef.current = { trackId: track.id, dur: resolvedDur };
    musicProvider.getLyrics(track, resolvedDur).then((res) => {
      if (!cancelled) {
        setLyricsData(res);
        setLyricsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Nếu track chưa có sẵn durationSeconds -> chờ tối đa 1.1s để YouTube trả về thời lượng thật rồi mới tìm LRC chuẩn
  useEffect(() => {
    if (!currentTrack?.id) return;
    const liveDur = useProgressStore.getState().duration || currentTrack.durationSeconds || 0;
    if (liveDur >= 15 || !currentTrack.videoId) {
      return loadLyrics(currentTrack, liveDur);
    }
    let cleanupFetch = null;
    setLyricsLoading(true);
    setLyricsData(null);
    const waitTimer = setTimeout(() => {
      const updatedDur = useProgressStore.getState().duration || currentTrack.durationSeconds || 0;
      cleanupFetch = loadLyrics(currentTrack, updatedDur);
    }, 1100);
    return () => {
      clearTimeout(waitTimer);
      cleanupFetch?.();
    };
  }, [currentTrack?.id, currentTrack?.videoId, currentTrack?.durationSeconds, loadLyrics]);

  // Khi YouTube báo thời lượng thật khác > 5s so với lúc tìm ban đầu -> tự khớp lại bản LRC đúng thời lượng
  useEffect(() => {
    if (!currentTrack?.id || !duration || duration < 15 || lyricsLoading) return;
    const prev = lyricsFetchedDurRef.current;
    if (prev.trackId === currentTrack.id && (prev.dur < 15 || Math.abs(prev.dur - duration) > 5)) {
      const lrcDur = Number(lyricsData?.lrcDuration || 0);
      if (!lrcDur || Math.abs(lrcDur - duration) > 5) {
        loadLyrics(currentTrack, duration);
      } else {
        lyricsFetchedDurRef.current = { trackId: currentTrack.id, dur: Math.round(duration) };
      }
    }
  }, [currentTrack, duration, lyricsLoading, lyricsData?.lrcDuration, loadLyrics]);

  // Hỗ trợ chuyển đổi nhanh giữa nhiều bản LRC đồng bộ (nếu LRCLIB có nhiều phiên bản cho bài hát)
  const syncedCandidates = useMemo(() => {
    if (Array.isArray(lyricsData?.candidates) && lyricsData.candidates.length > 0) {
      return lyricsData.candidates;
    }
    if (lyricsData?.syncedLyrics) {
      return [{
        syncedLyrics: lyricsData.syncedLyrics,
        plainLyrics: lyricsData.plainLyrics || null,
        lrcDuration: lyricsData.lrcDuration || null,
        source: lyricsData.source || 'LRCLIB',
      }];
    }
    return [];
  }, [lyricsData]);

  const activeCandidate = syncedCandidates.length
    ? syncedCandidates[candidateIdx % syncedCandidates.length]
    : null;

  const rawParsedLyrics = useMemo(
    () => parseLrc(activeCandidate?.syncedLyrics || lyricsData?.syncedLyrics || lyricsData?.rawSyncedLyrics),
    [activeCandidate?.syncedLyrics, lyricsData?.syncedLyrics, lyricsData?.rawSyncedLyrics]
  );

  const activeIntroShiftSec = Number(activeCandidate?.introShiftSec ?? lyricsData?.introShiftSec ?? 0);
  const activeOutroTrimSec = Number(activeCandidate?.outroTrimSec ?? 0);
  const isVideoLockedLyrics = Boolean(activeCandidate?.videoLocked ?? lyricsData?.videoLocked);
  const mvIntroSkipSec = Number(lyricsData?.mvIntroSkipSec || activeIntroShiftSec || 0);

  const introFit = useMemo(
    () =>
      inspectIntroAndLyricFit(rawParsedLyrics, {
        trackDuration: duration || currentTrack?.durationSeconds || 0,
        lrcDuration: activeCandidate?.lrcDuration || lyricsData?.lrcDuration || 0,
        introShiftSec: activeIntroShiftSec,
        videoLocked: isVideoLockedLyrics,
      }),
    [
      rawParsedLyrics,
      duration,
      currentTrack?.durationSeconds,
      activeCandidate?.lrcDuration,
      lyricsData?.lrcDuration,
      activeIntroShiftSec,
      isVideoLockedLyrics,
    ]
  );

  // Kiểm chứng cuối cùng khi có thời lượng thực của YouTube -> loại bỏ video dạo đầu quá dài hoặc lệch lời
  const syncCheck = useMemo(() => {
    if (!rawParsedLyrics.length) return { valid: false, reason: 'none' };
    if (Math.abs(savedTrackOffset) >= 0.05) {
      return { valid: true, reason: 'user_synced' };
    }
    if (!activeCandidate?.syncedLyrics && !lyricsData?.syncedLyrics && lyricsData?.rawSyncedLyrics) {
      return { valid: false, reason: 'mv_intro_mismatch' };
    }
    if (introFit.hasLongIntro || introFit.hasSevereMismatch) {
      return {
        valid: false,
        reason: introFit.hasLongIntro ? 'long_intro_unfit' : 'lyric_mismatch',
      };
    }
    return validateSyncedLyrics(rawParsedLyrics, {
      trackDuration: duration || currentTrack?.durationSeconds || 0,
      lrcDuration: activeCandidate?.lrcDuration || lyricsData?.lrcDuration || 0,
      tempoVariant: lyricsData?.tempoVariant || 'normal',
      videoLocked: isVideoLockedLyrics,
      introShiftSec: activeIntroShiftSec,
      outroTrimSec: activeOutroTrimSec,
    });
  }, [
    rawParsedLyrics,
    savedTrackOffset,
    activeCandidate?.syncedLyrics,
    lyricsData?.syncedLyrics,
    lyricsData?.rawSyncedLyrics,
    introFit.hasLongIntro,
    introFit.hasSevereMismatch,
    duration,
    currentTrack?.durationSeconds,
    activeCandidate?.lrcDuration,
    lyricsData?.lrcDuration,
    lyricsData?.tempoVariant,
    isVideoLockedLyrics,
    activeIntroShiftSec,
    activeOutroTrimSec,
  ]);

  const parsedLyrics = syncCheck.valid ? rawParsedLyrics : [];
  const canLiveAnchorUnmappedMv = Boolean(!syncCheck.valid && rawParsedLyrics.length >= 4);
  const reactiveSwapAttemptedRef = useRef(new Set());

  // Phản xạ thông minh: Nếu bài trong Album có ảnh vuông (như IDK 5:07) nhưng thời lượng lệch bản gốc (3:16),
  // tự động tìm bản Audio gốc đúng thời lượng 3:16 và đổi liền mạch nếu đang ở đoạn mở đầu MV!
  useEffect(() => {
    if (!smartAudioPriority || !currentTrack?.videoId || currentTrack.swappedToAudio) return;
    if (syncCheck.valid || lyricsLoading) return;
    const reason = syncCheck.reason || lyricsData?.syncDisabledReason;
    if (reason !== 'mv_intro_mismatch' && reason !== 'duration_mismatch' && reason !== 'long_intro_unfit' && reason !== 'lyric_mismatch') return;

    const origVid = currentTrack.videoId;
    if (reactiveSwapAttemptedRef.current.has(origVid)) return;
    reactiveSwapAttemptedRef.current.add(origVid);

    const studioDur = Number(activeCandidate?.lrcDuration || lyricsData?.lrcDuration || 0);
    let cancelled = false;
    musicProvider
      .resolveOfficialAudioTrack(currentTrack, {
        expectedDuration: studioDur,
        force: true,
        timeoutMs: 3000,
      })
      .then((swapped) => {
        if (cancelled || !swapped?.videoId || swapped.videoId === origVid) return;
        const latest = usePlayerStore.getState();
        const curPos = useProgressStore.getState().currentTime || 0;
        if (latest.currentTrack?.videoId === origVid && curPos <= 16) {
          applyAudioSwapToCurrentTrack(swapped);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    smartAudioPriority,
    currentTrack,
    syncCheck.valid,
    syncCheck.reason,
    lyricsData?.syncDisabledReason,
    lyricsData?.lrcDuration,
    activeCandidate?.lrcDuration,
    lyricsLoading,
    applyAudioSwapToCurrentTrack,
  ]);
  const isMismatchedMvTrack = Boolean(
    !syncCheck.valid &&
      (canLiveAnchorUnmappedMv ||
        lyricsData?.syncDisabledReason === 'mv_intro_mismatch' ||
        lyricsData?.syncDisabledReason === 'duration_mismatch')
  );

  const fallbackPlainLyrics = useMemo(() => {
    if (hideMismatchedLyrics && isMismatchedMvTrack) return null;
    if (activeCandidate?.plainLyrics) return activeCandidate.plainLyrics;
    if (lyricsData?.plainLyrics) return lyricsData.plainLyrics;
    if (lyricsData?.syncedLyrics) return extractPlainLyricsFromLrc(lyricsData.syncedLyrics);
    if (lyricsData?.rawSyncedLyrics) return extractPlainLyricsFromLrc(lyricsData.rawSyncedLyrics);
    return null;
  }, [
    hideMismatchedLyrics,
    isMismatchedMvTrack,
    activeCandidate?.plainLyrics,
    lyricsData?.plainLyrics,
    lyricsData?.syncedLyrics,
    lyricsData?.rawSyncedLyrics,
  ]);

  // Tự động tinh chỉnh độ khớp lời + tự trừ đoạn mở đầu MV từ SponsorBlock
  const { autoLeadSec, tempoScale, effectiveIntroShift } = useMemo(() => {
    const rate = playbackRate || 1;
    const lead = (currentTrack?.videoId ? 0.15 : 0.06) * rate;
    // Khi người dùng đã Khớp 1 chạm (savedTrackOffset != 0) thì dùng mốc người dùng, ngược lại dùng SponsorBlock
    const introShift = Math.abs(savedTrackOffset) >= 0.05 ? 0 : activeIntroShiftSec;

    let scale = 1;
    const variant = lyricsData?.tempoVariant || 'normal';
    const lrcDur = Number(activeCandidate?.lrcDuration || lyricsData?.lrcDuration || 0);
    const musicDur = Math.max(0, duration - introShift - activeOutroTrimSec);
    if (variant !== 'normal' && lrcDur > 20 && musicDur > 20) {
      const ratio = lrcDur / musicDur;
      if (variant === 'slowed' && ratio >= 0.68 && ratio <= 0.96) {
        scale = ratio;
      } else if (variant === 'speedup' && ratio >= 1.04 && ratio <= 1.42) {
        scale = ratio;
      }
    }

    return { autoLeadSec: lead, tempoScale: scale, effectiveIntroShift: introShift };
  }, [
    currentTrack?.videoId,
    playbackRate,
    savedTrackOffset,
    activeIntroShiftSec,
    activeOutroTrimSec,
    lyricsData?.tempoVariant,
    activeCandidate?.lrcDuration,
    lyricsData?.lrcDuration,
    duration,
  ]);

  const handleCycleLyricVersion = () => {
    if (syncedCandidates.length <= 1) return;
    const nextIdx = (candidateIdx + 1) % syncedCandidates.length;
    setCandidateIdx(nextIdx);
    setSavedTrackOffset(0);
    setTapSyncMode(false);
    saveLyricSyncPref(trackSyncKey, { candidateIdx: nextIdx, offset: 0 });
  };

  const handleResetTrackSync = () => {
    setSavedTrackOffset(0);
    setTapSyncMode(false);
    saveLyricSyncPref(trackSyncKey, { offset: 0 });
  };

  // Đồng hồ nội suy 60 FPS ổn định (bám sát tốc độ phát & tự nhớ độ khớp riêng từng bài)
  useEffect(() => {
    if (!isFullScreen || !parsedLyrics.length) {
      setActiveLineIndex(-1);
      return;
    }

    let rafId = null;
    const rate = playbackRate || 1;

    const computeLineIndex = () => {
      const prog = useProgressStore.getState();
      const baseTime = prog.currentTime || 0;
      const elapsed =
        isPlaying && !isBuffering && prog.updatedAt > 0
          ? Math.min(0.25, Math.max(0, (performance.now() - prog.updatedAt) / 1000)) * rate
          : 0;
      const syncedTime = (baseTime + elapsed - effectiveIntroShift) * tempoScale + autoLeadSec + savedTrackOffset;

      let lo = 0;
      let hi = parsedLyrics.length - 1;
      let idx = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (syncedTime >= parsedLyrics[mid].time) {
          idx = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      setActiveLineIndex((prev) => (prev === idx ? prev : idx));
    };

    computeLineIndex();
    if (isPlaying && !isBuffering) {
      const loop = () => {
        computeLineIndex();
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isFullScreen, parsedLyrics, isPlaying, isBuffering, playbackRate, autoLeadSec, tempoScale, effectiveIntroShift, savedTrackOffset]);

  useEffect(() => {
    if (fullScreenTab === 'lyrics' && activeLineRef.current && lyricsContainerRef.current) {
      const container = lyricsContainerRef.current;
      const el = activeLineRef.current;
      const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }, [activeLineIndex, fullScreenTab]);

  if (!isFullScreen || !currentTrack) return null;

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const activeBackdropInfo = BACKDROP_MODES.find((m) => m.id === backdropMode) || BACKDROP_MODES[0];
  const BackdropIcon = activeBackdropInfo.icon;
  const upNextTracks = queue.slice(currentIndex + 1, currentIndex + 4);
  const isWaitingForVocal = parsedLyrics.length > 0 && activeLineIndex < 0;
  const firstVocalTimeSec = parsedLyrics.length
    ? Math.max(0, (parsedLyrics[0].time - savedTrackOffset - autoLeadSec) / (tempoScale || 1) + effectiveIntroShift)
    : 0;
  const inMvIntroSegment = mvIntroSkipSec >= 6 && currentTime < mvIntroSkipSec - 1;
  const currentLyricLine =
    activeLineIndex >= 0
      ? parsedLyrics[activeLineIndex]?.text
      : isWaitingForVocal
      ? inMvIntroSegment
        ? `Đang mở đầu MV • Vào nhạc lúc ${formatTime(mvIntroSkipSec)}`
        : `Nhạc dạo mở đầu • Vào lời lúc ${formatTime(firstVocalTimeSec)}`
      : null;

  return (
    <div className="fixed inset-0 h-[100dvh] z-50 bg-[#06070B] flex flex-col overflow-hidden select-none">
      {/* =========================================================
          ADAPTIVE BACKDROP LAYER (3 selectable modes: Vivid / Sharp / Minimal)
         ========================================================= */}
      {artSrc && backdropMode === 'vivid' && (
        <>
          {/* Flowing multi-layer saturated artwork mesh (Apple Music style) */}
          <div
            className={`absolute -inset-16 opacity-60 blur-[52px] saturate-[2.1] contrast-[1.12] pointer-events-none transition-all duration-700 player-mesh-a ${
              !isPlaying ? 'paused-anim' : ''
            }`}
            style={{
              backgroundImage: `url(${artSrc})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />
          <div
            className={`absolute -inset-24 opacity-45 blur-[70px] saturate-[2.4] mix-blend-screen pointer-events-none transition-all duration-700 player-mesh-b ${
              !isPlaying ? 'paused-anim' : ''
            }`}
            style={{
              backgroundImage: `url(${artSrc})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />
          {/* Balanced scrim keeping vivid edge colors while ensuring crisp text contrast */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 50% 35%, rgba(8,9,16,0.28) 0%, rgba(6,7,12,0.62) 68%, rgba(4,5,9,0.82) 100%)',
            }}
          />
        </>
      )}

      {(artSrc || currentTrack.videoId) && backdropMode === 'sharp' && (
        <>
          {/* Crisp, high-resolution full-bleed artwork background without muddy blur */}
          <HdImage
            src={currentTrack.thumbnail}
            videoId={currentTrack.videoId}
            cropLetterbox={false}
            alt=""
            aria-hidden="true"
            className={`absolute inset-0 w-full h-full object-cover object-center brightness-[0.48] contrast-[1.08] saturate-[1.18] pointer-events-none transition-all duration-700 ${
              isLetterboxedYtThumb(artSrc) ? 'scale-[1.18]' : 'scale-[1.02]'
            }`}
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 30% 45%, rgba(5,6,11,0.22) 0%, rgba(5,6,11,0.55) 60%, rgba(5,6,11,0.84) 100%)',
            }}
          />
        </>
      )}

      {artSrc && backdropMode === 'minimal' && (
        <>
          <div
            className="absolute inset-0 opacity-22 blur-[75px] scale-110 pointer-events-none"
            style={{
              backgroundImage: `url(${artSrc})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />
          <div className="absolute inset-0 bg-[#06070B]/80 pointer-events-none" />
        </>
      )}

      {/* Header */}
      <div className="relative z-10 flex items-center justify-between px-3.5 sm:px-6 pt-3 sm:pt-5 pb-2 gap-2 flex-shrink-0">
        <button
          onClick={() => setFullScreen(false)}
          className="p-2.5 rounded-full liquid-btn-ghost"
          title="Thu gọn"
        >
          <ChevronDown className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1 p-1 rounded-full liquid-glass">
          {[
            { id: 'cover', label: 'Nhạc', icon: Disc3 },
            { id: 'lyrics', label: 'Lời', icon: Mic2 },
            { id: 'queue', label: 'Hàng đợi', icon: ListMusic },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = fullScreenTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setFullScreenTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                  active ? 'liquid-pill-active' : 'text-[#B2B7CA] hover:text-white border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={reloadCurrentTrack}
            className={`p-2 rounded-full liquid-btn-ghost ${isBuffering ? 'text-amber-300 border-amber-400/30' : 'text-[#C4B5FD]'}`}
            title="Làm mới nhanh luồng phát nếu nhạc bị đứng hoặc lag"
          >
            <RefreshCw className={`w-4 h-4 ${isBuffering ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => setAfkMode(true)}
            className="px-3 py-2 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/25 text-emerald-300 text-xs font-medium inline-flex items-center gap-1.5"
            title="Chuyển sang chế độ Treo máy tối giản (Alt + M)"
          >
            <Leaf className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Treo máy</span>
          </button>
          <button
            onClick={cycleBackdrop}
            className="px-3 py-2 rounded-full liquid-btn-ghost text-xs font-medium inline-flex items-center gap-1.5"
            title="Đổi hiệu ứng nền (Sống động / Nền rõ nét / Tối sâu)"
          >
            <BackdropIcon className="w-3.5 h-3.5 text-[#C4B5FD]" />
            <span className="hidden sm:inline">{activeBackdropInfo.label}</span>
          </button>
          <button
            onClick={() => toggleFavorite(currentTrack)}
            className="p-2.5 rounded-full liquid-btn-ghost"
            title="Yêu thích"
          >
            <Heart className={`w-5 h-5 ${isFav ? 'fill-[#A78BFA] text-[#A78BFA]' : 'text-white'}`} />
          </button>
        </div>
      </div>

      {playerError && (
        <div className="relative z-10 mx-auto max-w-xl px-4 py-2 rounded-2xl bg-red-500/15 border border-red-400/25 text-xs text-red-200 text-center backdrop-blur-md">
          {playerError}
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 sm:px-8 py-2.5 flex flex-col items-center justify-start sm:justify-center">
        {fullScreenTab === 'cover' && (
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* LEFT / CENTER STAGE: Crisp HD Cover + Aura Halo + Vinyl + Spectrum Visualizer */}
            <div className="lg:col-span-6 flex flex-col items-center">
              <div className="relative group">
                {/* Reactive colored glow halo matching artwork */}
                {artSrc && (
                  <div
                    className={`absolute -inset-5 rounded-[40px] blur-2xl saturate-[1.8] pointer-events-none player-aura-pulse ${
                      !isPlaying ? 'paused-anim opacity-30' : ''
                    }`}
                    style={{
                      backgroundImage: `url(${artSrc})`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }}
                  />
                )}

                {/* Subtle spinning vinyl peeking on the right when playing (desktop) */}
                <div
                  className={`hidden sm:flex items-center justify-center absolute top-1/2 -translate-y-1/2 -right-12 w-56 h-56 rounded-full bg-gradient-to-br from-[#161822] via-[#090A10] to-[#1D2030] border border-white/10 shadow-2xl transition-all duration-700 pointer-events-none ${
                    isPlaying ? 'translate-x-0 opacity-95' : '-translate-x-10 opacity-0'
                  }`}
                >
                  <div
                    className={`w-full h-full rounded-full flex items-center justify-center vinyl-spin ${
                      !isPlaying ? 'paused-anim' : ''
                    }`}
                    style={{
                      background:
                        'repeating-radial-gradient(circle at center, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 2px, transparent 6px)',
                    }}
                  >
                    <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-white/20">
                      <HdImage src={currentTrack.thumbnail} videoId={currentTrack.videoId} alt="" className="w-full h-full object-cover" />
                    </div>
                  </div>
                </div>

                {/* Crisp HD Cover Frame with Apple Music-style Slide Transition */}
                <div
                  key={currentTrack.id}
                  className={`relative p-2 rounded-[30px] liquid-glass shadow-[0_28px_70px_rgba(0,0,0,0.65)] ${
                    slideDirection === 'prev' ? 'animate-cover-slide-prev' : 'animate-cover-slide-next'
                  }`}
                >
                  <div
                    className={`w-64 h-64 sm:w-80 sm:h-80 rounded-[24px] overflow-hidden bg-black/50 transition-transform duration-500 ${
                      isPlaying ? 'scale-100' : 'scale-[0.97] opacity-90'
                    }`}
                  >
                    <HdImage
                      src={currentTrack.thumbnail}
                      videoId={currentTrack.videoId}
                      alt={currentTrack.title}
                      onResolvedUrl={setArtSrc}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </div>

              {/* Animated 20-bar Audio Spectrum Visualizer */}
              <div className="mt-6 h-10 flex items-end justify-center gap-1.5 px-4">
                {SPECTRUM_BARS.map((bar, idx) => (
                  <span
                    key={idx}
                    className={`spectrum-bar ${!isPlaying ? 'paused-anim opacity-30' : ''}`}
                    style={{
                      height: `${bar.h}px`,
                      '--dur': bar.dur,
                      '--delay': bar.delay,
                    }}
                  />
                ))}
              </div>

              {/* Mobile Title & Artist & Live Single-Line Lyric Ticker */}
              <div className="lg:hidden mt-4 text-center w-full max-w-sm space-y-1.5">
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white truncate">
                  {currentTrack.title}
                </h2>
                <button
                  onClick={() => onOpenArtist && onOpenArtist(currentTrack)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-[#D2D6E6] transition-colors"
                >
                  <UserRound className="w-3.5 h-3.5 text-[#C4B5FD]" />
                  <span className="truncate max-w-[220px]">{currentTrack.artist}</span>
                </button>
                {currentLyricLine && (
                  <button
                    onClick={() => setFullScreenTab('lyrics')}
                    className="block mx-auto pt-1 text-xs text-[#C4B5FD]/90 hover:text-white truncate max-w-xs transition-colors"
                  >
                    ♪ {currentLyricLine}
                  </button>
                )}
              </div>
            </div>

            {/* RIGHT STAGE (Desktop Live Info + Synced Lyrics Preview + Up Next) */}
            <div className="hidden lg:flex lg:col-span-6 flex-col gap-5">
              <div className="space-y-2.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full liquid-glass text-[11px] font-semibold tracking-wider uppercase text-[#C4B5FD]">
                  <span className={`w-2 h-2 rounded-full ${isPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-white/40'}`} />
                  {isPlaying ? 'Đang phát • Hi-Res Audio' : 'Đang tạm dừng'}
                </div>
                <h2 className="text-3xl xl:text-4xl font-extrabold tracking-tight text-white leading-tight line-clamp-2">
                  {currentTrack.title}
                </h2>
                <button
                  onClick={() => onOpenArtist && onOpenArtist(currentTrack)}
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full liquid-btn-ghost text-sm font-medium"
                  title="Xem trang nghệ sĩ"
                >
                  <UserRound className="w-4 h-4 text-[#C4B5FD]" />
                  <span>{currentTrack.artist}</span>
                </button>
              </div>

              {/* Live Synced Lyrics Spotlight Card */}
              <div
                onClick={() => setFullScreenTab('lyrics')}
                className="p-5 rounded-3xl liquid-glass cursor-pointer hover:border-violet-400/35 transition-all space-y-2.5"
              >
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#9CA1B4]">
                  <span className="inline-flex items-center gap-1.5 text-[#C4B5FD] font-semibold">
                    <Mic2 className="w-3.5 h-3.5" /> Lời bài hát trực tiếp
                  </span>
                  <span>Xem toàn bộ →</span>
                </div>

                {lyricsLoading ? (
                  <div className="space-y-2 py-2">
                    <div className="h-4 w-3/4 rounded-full bg-white/10 animate-pulse" />
                    <div className="h-4 w-1/2 rounded-full bg-white/5 animate-pulse" />
                  </div>
                ) : parsedLyrics.length > 0 ? (
                  <div className="space-y-1.5 min-h-[72px] flex flex-col justify-center">
                    {activeLineIndex < 0 ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#C4B5FD]">
                            <span className="inline-flex gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#A78BFA] animate-bounce" />
                              <span className="w-1.5 h-1.5 rounded-full bg-[#818CF8] animate-bounce" style={{ animationDelay: '0.15s' }} />
                              <span className="w-1.5 h-1.5 rounded-full bg-[#60A5FA] animate-bounce" style={{ animationDelay: '0.3s' }} />
                            </span>
                            {inMvIntroSegment
                              ? `Đoạn mở đầu MV • Vào nhạc lúc ${formatTime(mvIntroSkipSec)}`
                              : `Nhạc dạo mở đầu • Vào lời lúc ${formatTime(firstVocalTimeSec)}`}
                          </span>
                          {inMvIntroSegment && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                seekTo(mvIntroSkipSec);
                              }}
                              className="px-2.5 py-1 rounded-full bg-violet-500/25 hover:bg-violet-500/40 border border-violet-400/40 text-[11px] font-semibold text-white flex-shrink-0"
                            >
                              Bỏ qua intro MV →
                            </button>
                          )}
                        </div>
                        {parsedLyrics[0] && (
                          <p className="text-xs text-white/45 truncate">
                            Sắp hát: {parsedLyrics[0].text}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        {activeLineIndex > 0 && (
                          <p className="text-xs text-white/40 truncate">
                            {parsedLyrics[activeLineIndex - 1]?.text}
                          </p>
                        )}
                        <p className="text-lg font-bold text-white leading-snug drop-shadow-[0_0_14px_rgba(167,139,250,0.45)] line-clamp-2">
                          {parsedLyrics[activeLineIndex]?.text}
                        </p>
                        {parsedLyrics[activeLineIndex + 1] && (
                          <p className="text-xs text-white/50 truncate">
                            {parsedLyrics[activeLineIndex + 1]?.text}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                ) : fallbackPlainLyrics ? (
                  <p className="text-sm text-white/75 line-clamp-3 leading-relaxed">
                    {fallbackPlainLyrics}
                  </p>
                ) : (
                  <p className="text-xs text-[#8E93A8] py-2">
                    Chưa có lời cho bài này — bấm để thử tìm lại hoặc tận hưởng giai điệu.
                  </p>
                )}
              </div>

              {/* Compact Up Next Preview */}
              {upNextTracks.length > 0 && (
                <div className="p-4 rounded-3xl liquid-glass space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#9CA1B4] px-1">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <ListMusic className="w-3.5 h-3.5 text-[#93C5FD]" /> Tiếp theo trong hàng đợi
                    </span>
                    <button
                      onClick={() => setFullScreenTab('queue')}
                      className="text-[#C4B5FD] hover:text-white"
                    >
                      Tất cả ({queue.length})
                    </button>
                  </div>
                  <div className="space-y-1">
                    {upNextTracks.slice(0, 2).map((item, idx) => (
                      <button
                        key={`${item.id}-${idx}`}
                        onClick={() => playTrack(item, queue, true)}
                        className="w-full flex items-center gap-3 p-2 rounded-2xl hover:bg-white/[0.08] text-left transition-colors"
                      >
                        <div className="w-9 h-9 rounded-lg overflow-hidden border border-white/10 flex-shrink-0 bg-black/40">
                          <HdImage src={item.thumbnail} videoId={item.videoId} alt={item.title} className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">{item.title}</div>
                          <div className="text-[11px] text-[#9CA1B4] truncate">{item.artist}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {fullScreenTab === 'lyrics' && (
          <div
            ref={lyricsContainerRef}
            className="relative w-full max-w-2xl h-full overflow-y-auto no-scrollbar py-8 space-y-5 text-center"
          >
            {lyricsLoading && (
              <div className="space-y-3 py-12">
                <div className="h-5 w-48 mx-auto rounded-full bg-white/[0.08] animate-pulse" />
                <div className="h-5 w-64 mx-auto rounded-full bg-white/[0.06] animate-pulse" />
                <div className="h-5 w-52 mx-auto rounded-full bg-white/[0.05] animate-pulse" />
                <p className="text-[#9CA1B4] text-xs pt-2">Đang tìm lời bài hát (LRCLIB & YouTube Music)...</p>
              </div>
            )}

            {!lyricsLoading && parsedLyrics.length > 0 && (
              <>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full liquid-glass text-[11px] uppercase tracking-wider text-[#C4B5FD]">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span>
                      {Math.abs(savedTrackOffset) >= 0.05
                        ? 'Đã khớp riêng bài này'
                        : 'Tự động khớp nhạc'}{' '}
                      • {activeCandidate?.source || lyricsData?.source}
                    </span>
                  </div>

                  {syncedCandidates.length > 1 && (
                    <button
                      onClick={handleCycleLyricVersion}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full liquid-btn-ghost text-[11px] font-medium text-[#D2D6E6]"
                      title="Chuyển sang bản lời khác nếu bản này không khớp với video YouTube"
                    >
                      <Layers className="w-3 h-3 text-[#93C5FD]" />
                      <span>
                        Bản lời {(candidateIdx % syncedCandidates.length) + 1}/{syncedCandidates.length}
                      </span>
                    </button>
                  )}

                  <button
                    onClick={() => setTapSyncMode((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                      tapSyncMode
                        ? 'bg-emerald-500/25 border border-emerald-400/45 text-emerald-200'
                        : 'liquid-btn-ghost text-[#D2D6E6]'
                    }`}
                    title="Nếu bài MV bị lệch intro, bấm rồi chạm đúng câu ca sĩ đang hát để khớp tức thì 1 lần duy nhất"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span>{tapSyncMode ? 'Chạm câu đang hát...' : 'Khớp 1 chạm'}</span>
                  </button>

                  {Math.abs(savedTrackOffset) >= 0.05 && (
                    <button
                      onClick={handleResetTrackSync}
                      className="p-1.5 rounded-full liquid-btn-ghost text-[#9CA1B4] hover:text-white"
                      title="Quay lại tự động khớp mặc định"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {tapSyncMode && (
                  <p className="text-xs text-emerald-300/90 bg-emerald-500/10 border border-emerald-400/25 rounded-2xl px-3.5 py-2 max-w-md mx-auto">
                    Chạm trực tiếp vào câu hát mà ca sĩ đang hát lúc này — hệ thống sẽ tự căn chuẩn toàn bài và lưu lại cho lần nghe sau.
                  </p>
                )}

                {activeLineIndex < 0 && (
                  <div className="inline-flex flex-wrap items-center justify-center gap-2.5 px-4 py-2 rounded-2xl bg-violet-500/12 border border-violet-400/25 text-xs text-[#D8CCF8]">
                    <span>
                      {inMvIntroSegment
                        ? `♪ Đoạn mở đầu MV • Nhạc bắt đầu lúc ${formatTime(mvIntroSkipSec)}`
                        : `♪ Nhạc dạo mở đầu • Vào lời lúc ${formatTime(firstVocalTimeSec)}`}
                    </span>
                    {inMvIntroSegment && (
                      <button
                        type="button"
                        onClick={() => seekTo(mvIntroSkipSec)}
                        className="px-2.5 py-1 rounded-full bg-violet-500/30 hover:bg-violet-500/45 text-white font-semibold"
                      >
                        Bỏ qua intro MV →
                      </button>
                    )}
                  </div>
                )}

                <div className="space-y-4 py-4">
                  {parsedLyrics.map((line, i) => {
                    const isActive = i === activeLineIndex;
                    const isNear = Math.abs(i - activeLineIndex) <= 1;
                    const handleLineClick = () => {
                      if (tapSyncMode) {
                        const prog = useProgressStore.getState();
                        const elapsed =
                          isPlaying && !isBuffering && prog.updatedAt > 0
                            ? Math.min(0.25, Math.max(0, (performance.now() - prog.updatedAt) / 1000)) *
                              (playbackRate || 1)
                            : 0;
                        const liveNow = (prog.currentTime || 0) + elapsed;
                        const computedOffset = Math.round((line.time - liveNow * tempoScale - autoLeadSec) * 100) / 100;
                        setSavedTrackOffset(computedOffset);
                        saveLyricSyncPref(trackSyncKey, { offset: computedOffset });
                        setTapSyncMode(false);
                        setActiveLineIndex(i);
                        return;
                      }
                      const targetSeek =
                        (line.time - savedTrackOffset - autoLeadSec) / (tempoScale || 1) + effectiveIntroShift;
                      seekTo(Math.max(0, targetSeek));
                    };
                    return (
                      <button
                        key={`${line.time}-${i}`}
                        ref={isActive ? activeLineRef : null}
                        onClick={handleLineClick}
                        className={`block w-full text-center px-3 transition-all duration-150 ${
                          isActive
                            ? 'text-white text-xl sm:text-2xl font-bold scale-[1.03] drop-shadow-[0_0_16px_rgba(167,139,250,0.5)]'
                            : isNear
                            ? 'text-white/60 text-base sm:text-lg hover:text-white/90'
                            : 'text-white/35 text-base sm:text-lg hover:text-white/80'
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {!lyricsLoading && parsedLyrics.length === 0 && fallbackPlainLyrics && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full liquid-glass text-[11px] uppercase tracking-wider text-[#93C5FD]">
                    <span>
                      {canLiveAnchorUnmappedMv
                        ? 'Video có đoạn mở đầu MV khác bản gốc'
                        : 'Lời bài hát'}{' '}
                      • {lyricsData?.source}
                    </span>
                  </div>
                  {canLiveAnchorUnmappedMv && (
                    <button
                      onClick={() => setTapSyncMode((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                        tapSyncMode
                          ? 'bg-emerald-500/25 border border-emerald-400/45 text-emerald-200'
                          : 'bg-violet-500/25 hover:bg-violet-500/35 border border-violet-400/40 text-white'
                      }`}
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>{tapSyncMode ? 'Chạm câu ca sĩ đang hát...' : 'Khớp lời chạy 1 chạm cho MV này'}</span>
                    </button>
                  )}
                </div>

                {canLiveAnchorUnmappedMv && tapSyncMode ? (
                  <div className="space-y-3 py-2">
                    <p className="text-xs text-emerald-300/90 bg-emerald-500/10 border border-emerald-400/25 rounded-2xl px-3.5 py-2 max-w-md mx-auto">
                      Đợi đến khi ca sĩ cất giọng rồi chạm đúng vào câu đang hát bên dưới — lời sẽ lập tức tự chạy khớp 100% và lưu vĩnh viễn cho video này.
                    </p>
                    <div className="space-y-3">
                      {rawParsedLyrics.map((line, i) => (
                        <button
                          key={`anchor-${line.time}-${i}`}
                          onClick={() => {
                            const prog = useProgressStore.getState();
                            const elapsed =
                              isPlaying && !isBuffering && prog.updatedAt > 0
                                ? Math.min(0.25, Math.max(0, (performance.now() - prog.updatedAt) / 1000)) *
                                  (playbackRate || 1)
                                : 0;
                            const liveNow = (prog.currentTime || 0) + elapsed;
                            const computedOffset =
                              Math.round((line.time - liveNow * tempoScale - autoLeadSec) * 100) / 100;
                            setSavedTrackOffset(computedOffset);
                            saveLyricSyncPref(trackSyncKey, { offset: computedOffset });
                            setTapSyncMode(false);
                            setActiveLineIndex(i);
                          }}
                          className="block w-full text-center px-3 py-1 rounded-xl text-base sm:text-lg text-white/80 hover:text-white hover:bg-emerald-500/15 transition-colors"
                        >
                          {line.text}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <pre className="whitespace-pre-wrap font-sans text-base sm:text-lg text-white/90 leading-relaxed max-w-xl mx-auto">
                    {fallbackPlainLyrics}
                  </pre>
                )}
              </div>
            )}

            {!lyricsLoading && parsedLyrics.length === 0 && !fallbackPlainLyrics && (
              <div className="py-12 space-y-4">
                <p className="text-[#9CA1B4] text-sm max-w-md mx-auto leading-relaxed">
                  {hideMismatchedLyrics && isMismatchedMvTrack
                    ? 'Đã tự ẩn lời vì video MV này có thời lượng khác bản gốc và chưa tìm thấy bản Audio thay thế.'
                    : 'Chưa có lời cho bài hát này (nhạc không lời, bản remix DJ hoặc chưa có trên kho lời).'}
                </p>
                <button
                  onClick={() => loadLyrics(currentTrack, duration)}
                  className="px-4 py-2 rounded-full liquid-btn-ghost text-xs font-medium inline-flex items-center gap-2"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Thử tìm lại lời
                </button>
              </div>
            )}
          </div>
        )}

        {fullScreenTab === 'queue' && (
          <div className="w-full max-w-xl h-full overflow-y-auto space-y-2 pr-1">
            <div className="text-xs uppercase tracking-wider text-[#B2B7CA] mb-3 px-1">
              Hàng đợi phát ({queue.length} bài)
            </div>
            {queue.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                onClick={() => playTrack(item, queue, true)}
                className={`flex items-center gap-3 p-2.5 rounded-2xl cursor-pointer transition-all ${
                  idx === currentIndex
                    ? 'liquid-pill-active'
                    : 'liquid-glass hover:border-white/25'
                }`}
              >
                <div className="w-10 h-10 rounded-xl overflow-hidden border border-white/10 flex-shrink-0 bg-black/40">
                  <HdImage src={item.thumbnail} videoId={item.videoId} alt={item.title} className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate text-white">{item.title}</div>
                  <div className="text-xs text-[#B2B7CA] truncate">{item.artist}</div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFromQueue(idx);
                  }}
                  className="p-2 rounded-xl text-[#9CA1B4] hover:text-red-400 hover:bg-white/[0.06]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Controls Footer */}
      <div className="relative z-10 px-4 sm:px-6 pb-4 sm:pb-7 pt-1.5 safe-bottom-nav max-w-2xl w-full mx-auto flex-shrink-0">
        <div className="p-4 sm:p-5 rounded-3xl liquid-bar">
          <div className="flex items-center gap-3 text-xs text-[#B2B7CA] tabular-nums">
            <span className="w-10 text-right">{formatTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={currentTime}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="flex-1 liquid-range"
              style={{
                background: `linear-gradient(to right, #A78BFA 0%, #60A5FA ${pct}%, rgba(255,255,255,0.16) ${pct}%)`,
              }}
            />
            <span className="w-10">{formatTime(duration)}</span>
          </div>

          <div className="mt-3 flex items-center justify-between px-1 text-[11px]">
            <button
              onClick={cyclePlaybackRate}
              className={`px-2.5 py-1 rounded-full inline-flex items-center gap-1 transition-colors ${
                playbackRate !== 1
                  ? 'bg-violet-500/25 text-[#C4B5FD] border border-violet-400/35'
                  : 'text-[#9CA1B4] hover:text-white hover:bg-white/[0.08]'
              }`}
              title="Đổi tốc độ phát (0.75x - 2x)"
            >
              <Gauge className="w-3.5 h-3.5" />
              <span className="font-semibold">{playbackRate}x</span>
            </button>
            <div className="flex items-center gap-1.5">
              {queue.length > 1 && isPlaying && (
                <button
                  onClick={fadeToNextTrack}
                  disabled={isCrossfading}
                  className="px-2.5 py-1 rounded-full inline-flex items-center gap-1 transition-colors bg-white/[0.08] hover:bg-violet-500/25 text-[#E4E6EE] hover:text-white border border-white/10 disabled:opacity-50"
                  title="Chuyển DJ ngay sang bài kế tiếp (Mixxx Fade Now)"
                >
                  <FastForward className="w-3 h-3 text-[#C4B5FD]" />
                  <span>{isCrossfading ? 'Đang mix...' : 'Fade ngay'}</span>
                </button>
              )}
              <button
                onClick={cycleDjMixMode}
                className={`px-2.5 py-1 rounded-full inline-flex items-center gap-1 transition-colors ${
                  djMixEnabled
                    ? 'bg-violet-500/25 text-[#C4B5FD] border border-violet-400/35'
                    : 'text-[#9CA1B4] hover:text-white hover:bg-white/[0.08]'
                }`}
                title="Đổi nhanh chế độ Auto DJ kiểu Mixxx (Chuẩn / Lounge / Club / Tắt)"
              >
                <Disc3 className={`w-3.5 h-3.5 ${isCrossfading ? 'animate-spin' : ''}`} />
                <span>
                  Auto DJ:{' '}
                  {djMixEnabled
                    ? `${AUTO_DJ_MODES[djMixMode]?.shortLabel || 'Tùy chỉnh'} (${djMixDuration}s)`
                    : 'Tắt'}
                </span>
              </button>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between px-1 sm:px-4">
            <button
              onClick={toggleShuffle}
              className={`p-2 rounded-xl transition-colors ${
                shuffle ? 'text-[#C4B5FD] bg-violet-500/20' : 'text-[#9CA1B4] hover:text-white'
              }`}
            >
              <Shuffle className="w-5 h-5" />
            </button>
            <button onClick={prevTrack} className="p-2 text-white hover:scale-105 active:scale-95 transition-transform">
              <SkipBack className="w-7 h-7 fill-current" />
            </button>
            <button
              onClick={togglePlay}
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white text-[#06070B] flex items-center justify-center shadow-[0_12px_30px_rgba(255,255,255,0.25)] hover:scale-105 active:scale-95 transition-transform"
            >
              {isPlaying ? <Pause className="w-7 h-7 fill-current" /> : <Play className="w-7 h-7 fill-current ml-1" />}
            </button>
            <button onClick={() => nextTrack(false)} className="p-2 text-white hover:scale-105 active:scale-95 transition-transform">
              <SkipForward className="w-7 h-7 fill-current" />
            </button>
            <button
              onClick={cycleRepeat}
              className={`p-2 rounded-xl relative transition-colors ${
                repeat !== 'off' ? 'text-[#C4B5FD] bg-violet-500/20' : 'text-[#9CA1B4] hover:text-white'
              }`}
            >
              <Repeat className="w-5 h-5" />
              {repeat === 'one' && <span className="text-[10px] font-bold absolute top-0.5 right-0.5">1</span>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
