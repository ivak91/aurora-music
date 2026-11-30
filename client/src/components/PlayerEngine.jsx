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
import {
  IS_IOS_WEBKIT,
  MixxxAutoDJController,
  setDeckVolumeSafe,
} from '../audio/mixxxEngine';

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

export default function PlayerEngine() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const playTrigger = usePlayerStore((s) => s.playTrigger);
  const afkMode = usePlayerStore((s) => s.afkMode);
  const isFullScreen = usePlayerStore((s) => s.isFullScreen);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const sleepTimerEnd = usePlayerStore((s) => s.sleepTimerEnd);

  // Dual-Deck YouTube IFrame Refs (Deck A = 0, Deck B = 1)
  const decksRef = useRef([null, null]);
  const deckReadyRef = useRef([false, false]);

  // Direct Audio fallback & Watchdog refs
  const audioRef = useRef(null);
  const loadedTrackKeyRef = useRef('');
  const stallCountRef = useRef(0);
  const recoveryStageRef = useRef(0); // 0 = healthy, 1 = nudged, 2 = reloaded/deck-flipped
  const lastProgressTimeRef = useRef(0);
  const lastGoodTimeRef = useRef(0);

  // Instantiate standalone Mixxx AutoDJ Controller once
  const mixxxRef = useRef(null);
  if (!mixxxRef.current) {
    mixxxRef.current = new MixxxAutoDJController({
      getDecks: () => decksRef.current,
      isDeckReady: (idx) => Boolean(deckReadyRef.current[idx] && decksRef.current[idx]),
      getPlaybackConfig: () => {
        const s = usePlayerStore.getState();
        return {
          volume: s.volume,
          isMuted: s.isMuted,
          playbackRate: s.playbackRate || 1,
          durationSec: s.djMixDuration || 6,
          curve: s.djMixCurve || 'equal_power',
        };
      },
      onCommitTrack: (nextTrack, nextIndex) => {
        const s = usePlayerStore.getState();
        stallCountRef.current = 0;
        recoveryStageRef.current = 0;
        lastProgressTimeRef.current = 0;
        lastGoodTimeRef.current = 0;
        loadedTrackKeyRef.current = `${nextTrack.id}:${s.playTrigger}`;
        s.commitDJTransition(nextTrack, nextIndex);
      },
      onTelemetry: (telemetry) => {
        usePlayerStore.getState().setMixxxTelemetry(telemetry);
      },
    });
  }

  const getActiveDeckIdx = () => mixxxRef.current.getActiveDeckIdx();
  const getActiveDeck = () => decksRef.current[getActiveDeckIdx()];
  const isActiveDeckReady = () => Boolean(deckReadyRef.current[getActiveDeckIdx()] && getActiveDeck());

  /** Khôi phục luồng phát tức thì (tự đổi sang Deck dự phòng sạch nếu Deck chính đang treo) */
  const hardRecoverActiveTrack = (resumeSeconds = null) => {
    const store = usePlayerStore.getState();
    const active = store.currentTrack;
    if (!active) return;

    mixxxRef.current.cancel(false);
    stallCountRef.current = 0;

    if (active.videoId) {
      const targetSec = Math.max(
        0,
        typeof resumeSeconds === 'number' && Number.isFinite(resumeSeconds)
          ? resumeSeconds
          : lastGoodTimeRef.current || useProgressStore.getState().currentTime || 0
      );

      const standbyIdx = mixxxRef.current.getStandbyDeckIdx();
      if (deckReadyRef.current[standbyIdx] && decksRef.current[standbyIdx]) {
        try {
          getActiveDeck()?.setVolume?.(0);
          getActiveDeck()?.stopVideo?.();
        } catch {}
        mixxxRef.current.setActiveDeckIdx(standbyIdx);
      }

      const freshDeck = getActiveDeck();
      if (freshDeck?.loadVideoById) {
        mixxxRef.current.clearCued();
        loadedTrackKeyRef.current = `${active.id}:${store.playTrigger}`;
        try {
          setDeckVolumeSafe(freshDeck, store.volume, { isUserMuted: store.isMuted });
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

  // Unlock standby Deck B on the user's very first interaction (Chrome/Edge/Android autoplay policy)
  useEffect(() => {
    const onFirstGesture = () => {
      mixxxRef.current?.unlockStandbyDeckOnGesture();
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, []);

  // Register unified Seek, Mixxx Fade Now & Instant Reload handlers
  useEffect(() => {
    registerSeekHandler((sec) => {
      mixxxRef.current.cancel(true);
      mixxxRef.current.resetTriggerKey();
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
      mixxxRef.current.unlockStandbyDeckOnGesture();
      const quickSec = store.djMixEnabled ? store.djMixDuration : 5;
      return mixxxRef.current.startTransition(nextInfo, {
        durationSecOverride: quickSec,
        isManualFadeNow: true,
      });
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
            width: '200',
            height: '200',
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
                  if (iframe) {
                    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                    iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
                  }
                  const store = usePlayerStore.getState();

                  if (deckIndex === getActiveDeckIdx()) {
                    setDeckVolumeSafe(e.target, store.volume, { isUserMuted: store.isMuted });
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
                    // Keep standby deck unmuted at 0 volume on PC/Android so Chrome never pauses it on unMute!
                    if (!IS_IOS_WEBKIT) e.target.unMute?.();
                    e.target.setVolume?.(0);
                  }
                } catch {}
              },
              onStateChange: (e) => {
                if (deckIndex !== getActiveDeckIdx()) return;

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
                  if (!mixxxRef.current.isMixing()) {
                    store.setPlaying(false);
                    store.setBuffering(false);
                  }
                } else if (e.data === YTState.BUFFERING) {
                  if (!mixxxRef.current.isMixing()) store.setBuffering(true);
                } else if (e.data === YTState.ENDED) {
                  stallCountRef.current = 0;
                  if (!mixxxRef.current.isMixing()) {
                    store.nextTrack(true);
                  }
                }
              },
              onError: (e) => {
                if (deckIndex !== getActiveDeckIdx()) return;
                const code = e.data;
                stallCountRef.current = 0;
                mixxxRef.current.cancel(false);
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
      mixxxRef.current?.cancel(false);
    };
  }, []);

  // Load new track on manual change (selection, Next, Prev, or fallback ENDED)
  useEffect(() => {
    if (!currentTrack) return;
    const key = `${currentTrack.id}:${playTrigger}`;
    stallCountRef.current = 0;
    recoveryStageRef.current = 0;
    lastGoodTimeRef.current = 0;
    mixxxRef.current.resetTriggerKey();

    if (currentTrack.videoId) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
      }
      if (isActiveDeckReady() && loadedTrackKeyRef.current !== key) {
        mixxxRef.current.cancel(false);
        mixxxRef.current.clearCued();
        loadedTrackKeyRef.current = key;
        const store = usePlayerStore.getState();
        const startSec = store.consumeResumeSeekTime();
        const activeDeck = getActiveDeck();
        try {
          setDeckVolumeSafe(activeDeck, store.volume, { isUserMuted: store.isMuted });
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
      mixxxRef.current.cancel(false);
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

  // Sync play/pause state (never interrupt an active Mixxx crossfade while playing!)
  useEffect(() => {
    if (!currentTrack) return;
    if (mixxxRef.current.isMixing() && isPlaying) return;

    if (currentTrack.videoId && isActiveDeckReady()) {
      const activeDeck = getActiveDeck();
      try {
        const state = activeDeck.getPlayerState?.();
        if (isPlaying && state !== 1) {
          const store = usePlayerStore.getState();
          setDeckVolumeSafe(activeDeck, store.volume, { isUserMuted: store.isMuted });
          const resumeSec = store.consumeResumeSeekTime();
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
          mixxxRef.current.cancel(true);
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
    try {
      if (!mixxxRef.current.isMixing() && isActiveDeckReady()) {
        setDeckVolumeSafe(getActiveDeck(), volume, { isUserMuted: isMuted });
        mixxxRef.current._emitTelemetry(0, null);
      }
      if (audioRef.current) {
        audioRef.current.volume = isMuted ? 0 : volume / 100;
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

  // Adaptive progress polling + Mixxx AutoDJ Pre-Cue & Trigger + Turbo Anti-Freeze Watchdog
  useEffect(() => {
    const intervalMs = afkMode ? 800 : isFullScreen ? 200 : 350;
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
            if (!mixxxRef.current.isMixing()) {
              stallCountRef.current += intervalMs;
              if (stallCountRef.current >= 3200) {
                hardRecoverActiveTrack(0);
              }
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
          } else if (
            !mixxxRef.current.isMixing() &&
            (state === 3 || state === -1 || state === 5 || (state === 1 && !progressed))
          ) {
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

          // Mixxx AutoDJ FSM: Pre-Cue & Trigger
          const outroTrim = Math.max(0, Math.min(10, store.djOutroTrim || 0));
          const mixSec = Math.max(2, Math.min(12, store.djMixDuration || 6));
          const triggerPointSec = mixSec + outroTrim;
          const trackTriggerKey = `${active.id}:${store.currentIndex}`;

          if (
            state === 1 &&
            store.djMixEnabled &&
            !mixxxRef.current.isMixing() &&
            cur >= 3 &&
            dur >= triggerPointSec + 6 &&
            mixxxRef.current.triggeredTrackKey !== trackTriggerKey
          ) {
            const remaining = (dur - cur) / (store.playbackRate || 1);
            const nextInfo = store.peekNextTrack();

            if (nextInfo?.track?.videoId) {
              // 1. Pre-cue standby deck 10s before outro
              if (remaining <= triggerPointSec + 10) {
                mixxxRef.current.preCueNext(nextInfo.track);
              }

              // 2. Arm & start Mixxx crossfade with 1.2s buffer lead so both songs truly overlap
              const armLeadSec = IS_IOS_WEBKIT ? 0.2 : 1.2;
              if (remaining <= triggerPointSec + armLeadSec && remaining > 1.0) {
                mixxxRef.current.startTransition(nextInfo, {
                  durationSecOverride: mixSec,
                  isManualFadeNow: false,
                  trackKey: trackTriggerKey,
                });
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
  }, [afkMode, isFullScreen]);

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
      {/*
        YouTube IFrame official minimum size (200x200) inside visible stacking layer (z-[1], opacity 0.01)
        so Chromium/Edge/Android NEVER occlude or suspend Deck B during Dual-Deck Mixxx Crossfade!
      */}
      <div
        aria-hidden="true"
        className="fixed bottom-0 right-0 w-[200px] h-[200px] pointer-events-none z-[1] overflow-hidden"
        style={{ opacity: 0.01 }}
      >
        <div id="aurora-yt-deck-a" className="absolute inset-0 w-full h-full" />
        <div id="aurora-yt-deck-b" className="absolute inset-0 w-full h-full" />
      </div>
    </>
  );
}
