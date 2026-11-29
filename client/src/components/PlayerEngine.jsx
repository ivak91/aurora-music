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
    const outGain = Math.cos(Math.pow(clamped, 2.2) * 0.5 * Math.PI);
    const inGain = Math.sin(Math.pow(clamped, 0.45) * 0.5 * Math.PI);
    return { outGain, inGain };
  }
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

  // Auto DJ Mixxx transition refs
  const isMixingRef = useRef(false);
  const mixRafRef = useRef(null);
  const cuedNextVideoIdRef = useRef(null);
  const djIncomingCheckTimerRef = useRef(null);

  // Direct Audio fallback & Watchdog refs
  const audioRef = useRef(null);
  const loadedTrackKeyRef = useRef('');
  const stallCountRef = useRef(0);
  const recoveryStageRef = useRef(0);
  const lastProgressTimeRef = useRef(0);
  const lastGoodTimeRef = useRef(0);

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
   * Auto DJ Mixxx 2-Deck Crossfade:
   * - Gọi loadVideoById trực tiếp trên deck nhận (incoming) để đảm bảo YouTube vào tiếng ngay kể cả khi iframe ẩn.
   * - Kèm playVideo() dự phòng sau 500ms và kiểm tra trạng thái sau 2400ms.
   * - Hòa âm mượt theo đường cong Equal-Power / Linear / Fast Cut.
   */
  const startDJCrossfade = (nextInfo, durationSecOverride = null) => {
    const store = usePlayerStore.getState();
    if (isMixingRef.current || !nextInfo?.track) return false;

    const nextTrack = nextInfo.track;
    const resolvedSec =
      typeof durationSecOverride === 'number' && durationSecOverride > 0
        ? durationSecOverride
        : store.djMixDuration || 6;
    const mixMs = Math.max(2000, Math.min(12000, resolvedSec * 1000));
    const curveType = store.djMixCurve || 'equal_power';

    if (!nextTrack.videoId && audioRef.current && nextTrack.streamUrl) {
      store.nextTrack(true);
      return true;
    }

    if (!nextTrack.videoId) return false;

    const outgoingIdx = activeDeckIdxRef.current;
    const incomingIdx = 1 - outgoingIdx;
    const outgoing = decksRef.current[outgoingIdx];
    const incoming = decksRef.current[incomingIdx];

    if (!outgoing || !incoming || !deckReadyRef.current[incomingIdx]) {
      return false;
    }

    isMixingRef.current = true;
    store.setCrossfading(true);

    try {
      incoming.setVolume?.(0);
      incoming.setPlaybackRate?.(store.playbackRate || 1);
      incoming.loadVideoById?.({
        videoId: nextTrack.videoId,
        startSeconds: 0,
        suggestedQuality: 'small',
      });
      setTimeout(() => {
        try {
          if (activeDeckIdxRef.current === incomingIdx && incoming.getPlayerState?.() !== 1) {
            incoming.playVideo?.();
          }
        } catch {}
      }, 500);
    } catch {
      isMixingRef.current = false;
      store.setCrossfading(false);
      return false;
    }

    activeDeckIdxRef.current = incomingIdx;
    cuedNextVideoIdRef.current = null;
    stallCountRef.current = 0;
    lastProgressTimeRef.current = 0;
    lastGoodTimeRef.current = 0;
    recoveryStageRef.current = 0;
    loadedTrackKeyRef.current = `${nextTrack.id}:${store.playTrigger}`;
    store.commitDJTransition(nextTrack, nextInfo.index);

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
    }, 2400);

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
      if (!nextInfo?.track) return false;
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
        cancelDJMix(false);
        cuedNextVideoIdRef.current = null;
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
            if (store.isBuffering) store.setBuffering(false);
          } else if (!isMixingRef.current && (state === 3 || state === -1 || state === 5 || (state === 1 && !progressed))) {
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

          const outroTrim = Math.max(0, Math.min(10, store.djOutroTrim || 0));
          const mixSec = Math.max(2, Math.min(12, store.djMixDuration || 6));
          const triggerPointSec = mixSec + outroTrim;

          if (
            state === 1 &&
            store.djMixEnabled &&
            !isMixingRef.current &&
            dur > triggerPointSec + 6 &&
            cur > 2
          ) {
            const remaining = (dur - cur) / (store.playbackRate || 1);
            const nextInfo = store.peekNextTrack();

            if (nextInfo?.track?.videoId) {
              const standbyIdx = 1 - activeDeckIdxRef.current;
              const standby = decksRef.current[standbyIdx];

              if (
                remaining <= triggerPointSec + 8 &&
                cuedNextVideoIdRef.current !== nextInfo.track.videoId &&
                deckReadyRef.current[standbyIdx] &&
                standby
              ) {
                cuedNextVideoIdRef.current = nextInfo.track.videoId;
                try {
                  standby.setVolume?.(0);
                  standby.cueVideoById?.({
                    videoId: nextInfo.track.videoId,
                    startSeconds: 0,
                    suggestedQuality: 'small',
                  });
                } catch {}
              }

              if (remaining <= triggerPointSec && remaining > 0.35) {
                startDJCrossfade(nextInfo, mixSec);
              }
            }
          }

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
