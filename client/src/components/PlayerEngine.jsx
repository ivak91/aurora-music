import React, { useEffect, useRef } from 'react';
import {
  persistPlayerSession,
  registerFadeNowHandler,
  registerReloadHandler,
  registerSeekHandler,
  usePlayerStore,
} from '../stores/usePlayerStore';
import { useProgressStore } from '../stores/useProgressStore';
import { showToast } from '../stores/useToastStore';
import { musicProvider } from '../providers/musicProvider';
import { isLikelyMusicVideo } from '../utils/format';

let ytApiPromise = null;
function loadYouTubeIframeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('YouTube IFrame API timeout'));
    }, 15000);

    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      if (prev) prev();
      resolve(window.YT);
    };

    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        clearTimeout(timeout);
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
}

function computeMixxxCrossfade(t, curve = 'equal_power') {
  const clamped = Math.max(0, Math.min(1, t));
  if (curve === 'linear') {
    return { outGain: 1 - clamped, inGain: clamped };
  }
  if (curve === 'fast_cut') {
    // Mixxx Fast Cut / Club curve: giữ bài cũ chắc rồi cắt gọn, đẩy bài mới lên nhanh không rối trống
    const outGain = Math.cos(Math.pow(clamped, 2.2) * 0.5 * Math.PI);
    const inGain = Math.sin(Math.pow(clamped, 0.45) * 0.5 * Math.PI);
    return { outGain, inGain };
  }
  // Equal-Power default: giữ tổng năng lượng 100%, không hụt tiếng giữa đoạn chuyển
  return {
    outGain: Math.cos(clamped * 0.5 * Math.PI),
    inGain: Math.sin(clamped * 0.5 * Math.PI),
  };
}

export default function PlayerEngine() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const playTrigger = usePlayerStore((s) => s.playTrigger);
  const afkMode = usePlayerStore((s) => s.afkMode);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const sleepTimerEnd = usePlayerStore((s) => s.sleepTimerEnd);

  // Dual-Deck YouTube IFrame Refs (Deck A = 0, Deck B = 1)
  const decksRef = useRef([null, null]);
  const deckReadyRef = useRef([false, false]);
  const activeDeckIdxRef = useRef(0);

  // DJ Mix transition refs
  const isMixingRef = useRef(false);
  const mixRafRef = useRef(null);
  const cuedNextVideoIdRef = useRef(null);

  // Direct Audio fallback & Watchdog refs
  const audioRef = useRef(null);
  const loadedTrackKeyRef = useRef('');
  const stallCountRef = useRef(0);
  const recoveryStageRef = useRef(0); // 0 = healthy, 1 = nudged, 2 = reloaded/deck-flipped
  const lastProgressTimeRef = useRef(0);
  const lastGoodTimeRef = useRef(0);
  const djIncomingCheckTimerRef = useRef(null);

  const getActiveDeck = () => decksRef.current[activeDeckIdxRef.current];
  const getStandbyDeck = () => decksRef.current[1 - activeDeckIdxRef.current];
  const isActiveDeckReady = () => Boolean(deckReadyRef.current[activeDeckIdxRef.current] && getActiveDeck());

  const cancelDJMix = (restoreVolume = true) => {
    if (mixRafRef.current) {
      cancelAnimationFrame(mixRafRef.current);
      mixRafRef.current = null;
    }
    if (djIncomingCheckTimerRef.current) {
      clearTimeout(djIncomingCheckTimerRef.current);
      djIncomingCheckTimerRef.current = null;
    }
    const wasMixing = isMixingRef.current;
    isMixingRef.current = false;
    if (wasMixing) {
      usePlayerStore.getState().setCrossfading(false);
    }

    const standby = getStandbyDeck();
    if (standby) {
      try {
        standby.stopVideo?.();
        standby.setVolume?.(0);
      } catch {}
    }

    if (restoreVolume && wasMixing) {
      const store = usePlayerStore.getState();
      const targetVol = store.isMuted ? 0 : store.volume;
      try {
        getActiveDeck()?.setVolume?.(targetVol);
      } catch {}
    }
  };

  /** Khôi phục luồng phát tức thì (tự đổi sang Deck dự phòng sạch nếu Deck chính đang treo) */
  const hardRecoverActiveTrack = (resumeSeconds = null) => {
    const store = usePlayerStore.getState();
    const active = store.currentTrack;
    if (!active) return;

    cancelDJMix(false);
    stallCountRef.current = 0;

    if (active.videoId) {
      const targetSec = Math.max(
        0,
        typeof resumeSeconds === 'number' && Number.isFinite(resumeSeconds)
          ? resumeSeconds
          : lastGoodTimeRef.current || useProgressStore.getState().currentTime || 0
      );

      // Nếu Deck dự phòng đã sẵn sàng, đổi hẳn sang Deck dự phòng để thoát khỏi iframe bị treo
      const standbyIdx = 1 - activeDeckIdxRef.current;
      if (deckReadyRef.current[standbyIdx] && decksRef.current[standbyIdx]) {
        try {
          getActiveDeck()?.stopVideo?.();
          getActiveDeck()?.setVolume?.(0);
        } catch {}
        activeDeckIdxRef.current = standbyIdx;
      }

      const freshDeck = getActiveDeck();
      if (freshDeck?.loadVideoById) {
        cuedNextVideoIdRef.current = null;
        loadedTrackKeyRef.current = `${active.id}:${store.playTrigger}`;
        try {
          freshDeck.setVolume?.(store.isMuted ? 0 : store.volume);
          freshDeck.setPlaybackRate?.(store.playbackRate || 1);
          freshDeck.loadVideoById({
            videoId: active.videoId,
            startSeconds: targetSec,
            suggestedQuality: 'small',
          });
        } catch {}
      }
    } else if (active.streamUrl && audioRef.current) {
      const targetSec = audioRef.current.currentTime || 0;
      audioRef.current.src = active.streamUrl;
      audioRef.current.currentTime = targetSec;
      audioRef.current.play().catch(() => {});
    }
  };

  /**
   * Bắt đầu chuyển bài kiểu DJ Mix:
   * - Deck mới (standby) phát đè trực tiếp lên Deck cũ (outgoing).
   * - Đường cong Equal-Power (cos / sin) giữ âm lượng tổng luôn 100%, mượt không hụt tiếng.
   */
  const startDJCrossfade = (nextInfo, durationSecOverride = null) => {
    const store = usePlayerStore.getState();
    if (isMixingRef.current || !nextInfo?.track?.videoId) return false;

    const outgoingIdx = activeDeckIdxRef.current;
    const incomingIdx = 1 - outgoingIdx;
    const outgoing = decksRef.current[outgoingIdx];
    const incoming = decksRef.current[incomingIdx];

    if (!outgoing || !incoming || !deckReadyRef.current[incomingIdx]) {
      return false;
    }

    isMixingRef.current = true;
    store.setCrossfading(true);
    const nextTrack = nextInfo.track;
    const resolvedSec =
      typeof durationSecOverride === 'number' && durationSecOverride > 0
        ? durationSecOverride
        : store.djMixDuration || 6;
    const mixMs = Math.max(2000, Math.min(12000, resolvedSec * 1000));
    const curveType = store.djMixCurve || 'equal_power';

    try {
      incoming.setVolume?.(0);
      incoming.setPlaybackRate?.(store.playbackRate || 1);
      const incomingLoadedVid = incoming.getVideoData?.()?.video_id;
      // Luôn giữ startSeconds: 0 để bảo toàn 100% khúc dạo đầu và độ khớp Smart Lyrics
      if (cuedNextVideoIdRef.current === nextTrack.videoId || incomingLoadedVid === nextTrack.videoId) {
        incoming.playVideo?.();
      } else {
        incoming.loadVideoById?.({
          videoId: nextTrack.videoId,
          startSeconds: 0,
          suggestedQuality: 'small',
        });
      }
    } catch {
      isMixingRef.current = false;
      store.setCrossfading(false);
      return false;
    }

    // Chuyển Deck chính sang Deck mới & báo store cập nhật UI + trượt ảnh bìa + Smart Lyrics
    activeDeckIdxRef.current = incomingIdx;
    cuedNextVideoIdRef.current = null;
    stallCountRef.current = 0;
    lastProgressTimeRef.current = 0;

    // Đánh dấu track key đã được DJ Mix nạp sẵn để useEffect không gọi loadVideoById lại
    loadedTrackKeyRef.current = `${nextTrack.id}:${store.playTrigger}`;
    recoveryStageRef.current = 0;
    lastGoodTimeRef.current = 0;
    store.commitDJTransition(nextTrack, nextInfo.index);

    // Chống treo Deck B khi DJ Mix: nếu sau 2.2s Deck mới vẫn chưa phát, nạp lại trực tiếp để không bị im lặng
    if (djIncomingCheckTimerRef.current) clearTimeout(djIncomingCheckTimerRef.current);
    djIncomingCheckTimerRef.current = setTimeout(() => {
      try {
        if (activeDeckIdxRef.current !== incomingIdx) return;
        const st = incoming.getPlayerState?.();
        const curT = incoming.getCurrentTime?.() || 0;
        if (st !== 1 && curT < 0.2 && usePlayerStore.getState().isPlaying) {
          incoming.loadVideoById?.({
            videoId: nextTrack.videoId,
            startSeconds: 0,
            suggestedQuality: 'small',
          });
        }
      } catch {}
    }, 2200);

    const startTime = performance.now();
    const step = (now) => {
      const t = Math.min((now - startTime) / mixMs, 1);
      const liveStore = usePlayerStore.getState();
      const liveMaxVol = liveStore.isMuted ? 0 : liveStore.volume;

      const { outGain, inGain } = computeMixxxCrossfade(t, curveType);
      const outVol = Math.round(outGain * liveMaxVol);
      const inVol = Math.round(inGain * liveMaxVol);

      try {
        outgoing.setVolume?.(Math.max(0, outVol));
        incoming.setVolume?.(Math.min(100, Math.max(0, inVol)));
      } catch {}

      if (t < 1 && isMixingRef.current) {
        mixRafRef.current = requestAnimationFrame(step);
      } else {
        mixRafRef.current = null;
        isMixingRef.current = false;
        usePlayerStore.getState().setCrossfading(false);
        try {
          outgoing.stopVideo?.();
          outgoing.setVolume?.(0);
          incoming.setVolume?.(liveMaxVol);
        } catch {}
      }
    };

    mixRafRef.current = requestAnimationFrame(step);
    return true;
  };

  // Register unified seek & Mixxx Fade Now handlers
  useEffect(() => {
    registerSeekHandler((sec) => {
      cancelDJMix(true);
      try {
        if (usePlayerStore.getState().currentTrack?.videoId && isActiveDeckReady()) {
          getActiveDeck().seekTo?.(sec, true);
        } else if (audioRef.current) {
          audioRef.current.currentTime = sec;
        }
      } catch {}
    });

    registerFadeNowHandler((nextInfo) => {
      const store = usePlayerStore.getState();
      if (!store.currentTrack?.videoId || !nextInfo?.track?.videoId) return false;
      const quickSec = store.djMixEnabled ? store.djMixDuration : 4;
      return startDJCrossfade(nextInfo, quickSec);
    });

    registerReloadHandler(() => {
      recoveryStageRef.current = 0;
      hardRecoverActiveTrack();
    });

    return () => {
      registerFadeNowHandler(null);
      registerReloadHandler(null);
    };
  }, []);

  // Initialize Dual YouTube IFrame Players (Deck A & Deck B) once at root
  useEffect(() => {
    let mounted = true;
    loadYouTubeIframeApi()
      .then((YT) => {
        if (!mounted || decksRef.current[0]) return;
        const validOrigin =
          window.location.origin.startsWith('http://') || window.location.origin.startsWith('https://')
            ? window.location.origin
            : undefined;

        const createDeck = (elementId, deckIndex) =>
          new YT.Player(elementId, {
            width: '100%',
            height: '100%',
            playerVars: {
              autoplay: 0,
              controls: 0,
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              enablejsapi: 1,
              ...(validOrigin ? { origin: validOrigin } : {}),
            },
            events: {
              onReady: (e) => {
                deckReadyRef.current[deckIndex] = true;
                try {
                  const iframe = e.target.getIframe?.();
                  if (iframe) iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                  const store = usePlayerStore.getState();

                  if (deckIndex === activeDeckIdxRef.current) {
                    e.target.setVolume?.(store.isMuted ? 0 : store.volume);
                    e.target.setPlaybackRate?.(store.playbackRate || 1);

                    const active = store.currentTrack;
                    if (active?.videoId) {
                      const startSec = store.resumeSeekTime || 0;
                      loadedTrackKeyRef.current = `${active.id}:${store.playTrigger}`;
                      if (store.isPlaying) {
                        e.target.loadVideoById({
                          videoId: active.videoId,
                          startSeconds: startSec,
                          suggestedQuality: 'small',
                        });
                        store.consumeResumeSeekTime();
                      } else {
                        e.target.cueVideoById({
                          videoId: active.videoId,
                          startSeconds: startSec,
                          suggestedQuality: 'small',
                        });
                      }
                    }
                  } else {
                    e.target.setVolume?.(0);
                  }
                } catch {}
              },
              onStateChange: (e) => {
                // Chỉ lắng nghe trạng thái từ Deck đang active để tránh Deck cũ vừa stop gây nhiễu
                if (deckIndex !== activeDeckIdxRef.current) return;

                const YTState = window.YT?.PlayerState;
                if (!YTState) return;
                const store = usePlayerStore.getState();

                if (e.data === YTState.PLAYING) {
                  stallCountRef.current = 0;
                  store.resetConsecutiveErrors();
                  store.setPlaying(true);
                  store.setBuffering(false);
                  store.setPlayerError(null);
                  try {
                    e.target.setPlaybackQuality?.('small');
                    e.target.setPlaybackRate?.(store.playbackRate || 1);
                  } catch {}
                } else if (e.data === YTState.PAUSED) {
                  stallCountRef.current = 0;
                  if (!isMixingRef.current) {
                    store.setPlaying(false);
                    store.setBuffering(false);
                  }
                } else if (e.data === YTState.BUFFERING) {
                  if (!isMixingRef.current) store.setBuffering(true);
                } else if (e.data === YTState.ENDED) {
                  stallCountRef.current = 0;
                  if (!isMixingRef.current) {
                    store.nextTrack(true);
                  }
                }
              },
              onError: (e) => {
                if (deckIndex !== activeDeckIdxRef.current) return;
                const code = e.data;
                stallCountRef.current = 0;
                cancelDJMix(false);
                const store = usePlayerStore.getState();
                if (code === 153) {
                  store.reportPlaybackError(
                    'Lỗi YouTube 153: Môi trường đang chặn HTTP Referer. Hãy chạy trên domain HTTPS.',
                    false
                  );
                } else if (code === 100 || code === 101 || code === 150) {
                  store.reportPlaybackError(
                    `Video này không cho phép nhúng (mã ${code}). Đang chuyển bài kế tiếp...`,
                    true
                  );
                } else {
                  store.reportPlaybackError(`Không thể phát bài hát này (mã ${code}).`, true);
                }
              },
            },
          });

        decksRef.current[0] = createDeck('aurora-yt-deck-a', 0);
        decksRef.current[1] = createDeck('aurora-yt-deck-b', 1);
      })
      .catch(() => {
        usePlayerStore
          .getState()
          .setPlayerError('Không tải được trình phát YouTube. Hãy kiểm tra kết nối mạng rồi tải lại.');
      });

    return () => {
      mounted = false;
      cancelDJMix(false);
    };
  }, []);

  // Load new track on manual change (selection, Next, Prev, or fallback ENDED)
  useEffect(() => {
    if (!currentTrack) return;
    const key = `${currentTrack.id}:${playTrigger}`;
    stallCountRef.current = 0;
    recoveryStageRef.current = 0;
    lastGoodTimeRef.current = 0;

    if (currentTrack.videoId) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
      }
      if (isActiveDeckReady() && loadedTrackKeyRef.current !== key) {
        const isAudioSwapOnly = Boolean(currentTrack.swappedToAudio);
        if (!isAudioSwapOnly) {
          cancelDJMix(false);
          cuedNextVideoIdRef.current = null;
        } else {
          if (mixRafRef.current) {
            cancelAnimationFrame(mixRafRef.current);
            mixRafRef.current = null;
          }
          isMixingRef.current = false;
          usePlayerStore.getState().setCrossfading(false);
        }
        loadedTrackKeyRef.current = key;
        const store = usePlayerStore.getState();
        const startSec = store.consumeResumeSeekTime();
        const activeDeck = getActiveDeck();
        try {
          activeDeck.setVolume?.(store.isMuted ? 0 : store.volume);
          activeDeck.setPlaybackRate?.(store.playbackRate || 1);
          if (store.isPlaying) {
            activeDeck.loadVideoById({
              videoId: currentTrack.videoId,
              startSeconds: startSec,
              suggestedQuality: 'small',
            });
          } else {
            activeDeck.cueVideoById({
              videoId: currentTrack.videoId,
              startSeconds: startSec,
              suggestedQuality: 'small',
            });
          }
        } catch {}
      }
    } else if (currentTrack.streamUrl && audioRef.current) {
      cancelDJMix(false);
      decksRef.current.forEach((p) => {
        try {
          p?.stopVideo?.();
        } catch {}
      });
      if (loadedTrackKeyRef.current !== key) {
        loadedTrackKeyRef.current = key;
        const startSec = usePlayerStore.getState().consumeResumeSeekTime();
        audioRef.current.src = currentTrack.streamUrl;
        audioRef.current.playbackRate = usePlayerStore.getState().playbackRate || 1;
        if (startSec > 0) {
          audioRef.current.currentTime = startSec;
        }
        if (usePlayerStore.getState().isPlaying) {
          audioRef.current.play().catch(() => {});
        }
      }
    }

    document.title = `${currentTrack.title} • ${currentTrack.artist} | Aurora Music`;

    // Ưu tiên Audio gốc thông minh: nếu bài trong Album/Nghệ sĩ là Video/MV -> tự tìm bản Audio gốc thay thế
    const liveStoreForSwap = usePlayerStore.getState();
    if (
      liveStoreForSwap.smartAudioPriority &&
      currentTrack.videoId &&
      !currentTrack.swappedToAudio &&
      isLikelyMusicVideo(currentTrack)
    ) {
      const origVid = currentTrack.videoId;
      musicProvider.resolveOfficialAudioTrack(currentTrack, { timeoutMs: 2800 }).then((swapped) => {
        if (!swapped?.videoId || swapped.videoId === origVid) return;
        const latest = usePlayerStore.getState();
        const curPos = useProgressStore.getState().currentTime || 0;
        // Chỉ đổi liền mạch khi vẫn đang phát đúng video đó và đang ở đoạn mở đầu (<= 14s)
        if (latest.currentTrack?.videoId === origVid && curPos <= 14) {
          latest.applyAudioSwapToCurrentTrack(swapped);
        }
      });
    }

    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album || 'Aurora Music',
          artwork: currentTrack.thumbnail
            ? [{ src: currentTrack.thumbnail, sizes: '512x512', type: 'image/jpeg' }]
            : [],
        });
        navigator.mediaSession.setActionHandler('play', () => usePlayerStore.getState().setPlaying(true));
        navigator.mediaSession.setActionHandler('pause', () => usePlayerStore.getState().setPlaying(false));
        navigator.mediaSession.setActionHandler('nexttrack', () => usePlayerStore.getState().nextTrack(false));
        navigator.mediaSession.setActionHandler('previoustrack', () => usePlayerStore.getState().prevTrack());
      } catch {}
    }
  }, [currentTrack?.id, playTrigger]);

  // Sync play/pause state
  useEffect(() => {
    if (!currentTrack) return;
    if (currentTrack.videoId && isActiveDeckReady()) {
      const activeDeck = getActiveDeck();
      try {
        const state = activeDeck.getPlayerState?.();
        if (isPlaying && state !== 1) {
          const resumeSec = usePlayerStore.getState().consumeResumeSeekTime();
          if (resumeSec > 0 && (state === -1 || state === 5)) {
            activeDeck.loadVideoById({
              videoId: currentTrack.videoId,
              startSeconds: resumeSec,
              suggestedQuality: 'small',
            });
          } else {
            activeDeck.playVideo?.();
          }
        }
        if (!isPlaying) {
          cancelDJMix(true);
          if (state === 1 || state === 3) {
            activeDeck.pauseVideo?.();
          }
        }
      } catch {}
    } else if (audioRef.current && currentTrack.streamUrl) {
      if (isPlaying) {
        if (!audioRef.current.src) audioRef.current.src = currentTrack.streamUrl;
        audioRef.current.play().catch(() => {});
      } else {
        audioRef.current.pause();
      }
    }
  }, [isPlaying, currentTrack?.id]);

  // Sync volume & mute
  useEffect(() => {
    const vol = isMuted ? 0 : volume;
    try {
      if (!isMixingRef.current && isActiveDeckReady()) {
        getActiveDeck().setVolume?.(vol);
      }
      if (audioRef.current) {
        audioRef.current.volume = vol / 100;
      }
    } catch {}
  }, [volume, isMuted]);

  // Sync playback rate (0.75x - 2x)
  useEffect(() => {
    try {
      decksRef.current.forEach((p, idx) => {
        if (deckReadyRef.current[idx] && p?.setPlaybackRate) {
          p.setPlaybackRate(playbackRate || 1);
        }
      });
      if (audioRef.current) {
        audioRef.current.playbackRate = playbackRate || 1;
      }
    } catch {}
  }, [playbackRate, currentTrack?.id]);

  // Adaptive low-CPU progress polling + DJ Mix Pre-Cue & Trigger + Anti-Freeze Watchdog
  useEffect(() => {
    const intervalMs = afkMode ? 800 : 200;
    let tickCounter = 0;

    const syncProgressOnce = () => {
      const store = usePlayerStore.getState();
      const active = store.currentTrack;
      if (!active || !store.isPlaying) return;

      tickCounter += 1;

      try {
        if (active.videoId && isActiveDeckReady()) {
          const activeDeck = getActiveDeck();
          const loadedVid = activeDeck.getVideoData?.()?.video_id;
          const isVideoMismatch = Boolean(loadedVid && loadedVid !== active.videoId);

          if (isVideoMismatch) {
            // Không thoát im lặng! Tăng bộ đếm treo để tự nạp lại nhanh nếu YouTube bị kẹt lúc chuyển video
            stallCountRef.current += intervalMs;
            if (stallCountRef.current >= 3200) {
              hardRecoverActiveTrack(0);
            }
            return;
          }

          const cur = activeDeck.getCurrentTime?.() || 0;
          const dur = activeDeck.getDuration?.() || active.durationSeconds || 0;
          const state = activeDeck.getPlayerState?.();
          const progressed = Math.abs(cur - lastProgressTimeRef.current) >= 0.03;

          if (state === 1 && progressed) {
            stallCountRef.current = 0;
            recoveryStageRef.current = 0;
            lastGoodTimeRef.current = cur;
            // Tự gỡ cờ buffering nếu YouTube quên bắn sự kiện PLAYING -> giữ đồng hồ lời 60 FPS không bị đứng
            if (store.isBuffering) store.setBuffering(false);
          } else if (!isMixingRef.current && (state === 3 || state === -1 || state === 5 || (state === 1 && !progressed))) {
            // Turbo Anti-Freeze Watchdog: 2.5s kích nhẹ -> 5.0s đổi Deck nạp lại -> 9.0s bỏ qua bài lỗi
            stallCountRef.current += intervalMs;
            if (stallCountRef.current >= 2500 && recoveryStageRef.current < 1) {
              recoveryStageRef.current = 1;
              activeDeck.playVideo?.();
            } else if (stallCountRef.current >= 5000 && recoveryStageRef.current < 2) {
              recoveryStageRef.current = 2;
              hardRecoverActiveTrack(lastGoodTimeRef.current || cur);
            } else if (stallCountRef.current >= 9000) {
              stallCountRef.current = 0;
              recoveryStageRef.current = 0;
              if (store.queue.length > 1) {
                showToast('Bài hát bị treo, đang tự chuyển bài kế tiếp...', 'info');
                store.nextTrack(true);
              } else {
                showToast('Đang tự làm mới luồng phát nhạc...', 'info');
                hardRecoverActiveTrack(lastGoodTimeRef.current || cur);
              }
            }
          } else {
            stallCountRef.current = 0;
          }
          lastProgressTimeRef.current = cur;

          if (!document.hidden && (state === 1 || (state === 2 && dur > 0))) {
            useProgressStore.getState().setProgress(cur, dur);
          }

          // Mixxx-style Auto DJ Dual-Deck Pre-Cue & Trigger (kèm Outro Trim an toàn 100% cho Lyrics)
          const outroTrim = Math.max(0, Math.min(10, store.djOutroTrim || 0));
          const triggerPointSec = (store.djMixDuration || 0) + outroTrim;
          if (
            state === 1 &&
            store.djMixEnabled &&
            store.djMixDuration > 0 &&
            !isMixingRef.current &&
            dur >= triggerPointSec + store.djMixDuration + 6
          ) {
            const remaining = (dur - cur) / (store.playbackRate || 1);
            const nextInfo = store.peekNextTrack();

            if (nextInfo?.track?.videoId) {
              const standbyIdx = 1 - activeDeckIdxRef.current;
              const standby = decksRef.current[standbyIdx];

              // 1. Nạp trước (cue) bài kế tiếp sớm 8 giây vào Deck dự phòng (luôn startSeconds: 0)
              if (
                remaining <= triggerPointSec + 8 &&
                cuedNextVideoIdRef.current !== nextInfo.track.videoId &&
                deckReadyRef.current[standbyIdx] &&
                standby
              ) {
                const nextVid = nextInfo.track.videoId;
                cuedNextVideoIdRef.current = nextVid;

                const cueIntoStandby = (vid) => {
                  try {
                    standby.setVolume?.(0);
                    standby.cueVideoById?.({
                      videoId: vid,
                      startSeconds: 0,
                      suggestedQuality: 'small',
                    });
                  } catch {}
                };

                if (store.smartAudioPriority && !nextInfo.track.swappedToAudio && isLikelyMusicVideo(nextInfo.track)) {
                  musicProvider
                    .resolveOfficialAudioTrack(nextInfo.track, { timeoutMs: 2400 })
                    .then((swapped) => {
                      if (swapped?.videoId && swapped.videoId !== nextVid) {
                        usePlayerStore.getState().patchQueueTrack(nextVid, swapped);
                        cuedNextVideoIdRef.current = swapped.videoId;
                        cueIntoStandby(swapped.videoId);
                      } else {
                        cueIntoStandby(nextVid);
                      }
                    })
                    .catch(() => cueIntoStandby(nextVid));
                } else {
                  cueIntoStandby(nextVid);
                }
              }

              // 2. Đúng mốc giao thoa (trước đoạn lặng cuối bài) -> Phát chồng 2 Deck kiểu Mixxx Auto DJ
              if (remaining <= triggerPointSec && remaining > 0.35) {
                startDJCrossfade(nextInfo);
              }
            }
          }

          // Persist current timestamp every ~5 seconds
          if (tickCounter % Math.max(1, Math.round(5000 / intervalMs)) === 0) {
            persistPlayerSession(store, cur);
          }
        } else if (audioRef.current) {
          const cur = audioRef.current.currentTime || 0;
          const dur = audioRef.current.duration || active.durationSeconds || 0;
          if (!document.hidden) {
            useProgressStore.getState().setProgress(cur, dur);
          }
          if (tickCounter % Math.max(1, Math.round(5000 / intervalMs)) === 0) {
            persistPlayerSession(store, cur);
          }
        }
      } catch {}
    };

    const timer = setInterval(syncProgressOnce, intervalMs);
    const onVisibility = () => {
      if (!document.hidden) syncProgressOnce();
    };
    const onBeforeUnload = () => {
      persistPlayerSession(usePlayerStore.getState());
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [afkMode]);

  // Sleep Timer watcher
  useEffect(() => {
    if (sleepTimerMode !== 'time' || !sleepTimerEnd) return;
    const timer = setInterval(() => {
      if (Date.now() >= sleepTimerEnd) {
        usePlayerStore.getState().setPlaying(false);
        usePlayerStore.getState().clearSleepTimer();
        showToast('Đã dừng nhạc theo hẹn giờ');
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [sleepTimerMode, sleepTimerEnd]);

  return (
    <>
      <audio
        ref={audioRef}
        onPlaying={() => {
          stallCountRef.current = 0;
          usePlayerStore.getState().resetConsecutiveErrors();
          usePlayerStore.getState().setPlaying(true);
          usePlayerStore.getState().setBuffering(false);
        }}
        onPause={() => usePlayerStore.getState().setPlaying(false)}
        onEnded={() => usePlayerStore.getState().nextTrack(true)}
        onError={() => usePlayerStore.getState().reportPlaybackError('Không thể tải luồng âm thanh.', true)}
      />
      {/* Dual-Deck hidden YouTube IFrame hosts (160x90 audio-only to minimize decoder load) */}
      <div
        aria-hidden="true"
        className="fixed -left-[9999px] -top-[9999px] w-[160px] h-[90px] opacity-0 pointer-events-none overflow-hidden -z-50"
      >
        <div id="aurora-yt-deck-a" className="w-full h-full" />
        <div id="aurora-yt-deck-b" className="w-full h-full" />
      </div>
    </>
  );
}
