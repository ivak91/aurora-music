import React, { useEffect, useRef } from 'react';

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

function applyYtVolume(player, vol, isMuted) {
  if (!player) return;
  try {
    const safeVol = Math.max(0, Math.min(100, Math.round(Number(vol) || 0)));
    if (isMuted || safeVol <= 0) {
      player.setVolume?.(0);
      player.mute?.();
    } else {
      player.unMute?.();
      player.setVolume?.(safeVol);
    }
  } catch {}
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

  const ytPlayerRef = useRef(null);
  const ytReadyRef = useRef(false);
  const loadedTrackKeyRef = useRef('');
  const loadAbortRef = useRef(null);

  // Anti-Freeze Watchdog refs (for YouTube fallback mode)
  const stallCountRef = useRef(0);
  const recoveryStageRef = useRef(0);
  const lastProgressTimeRef = useRef(0);
  const lastGoodTimeRef = useRef(0);

  const isYtReady = () => Boolean(ytReadyRef.current && ytPlayerRef.current);

  const stopYouTubeCleanly = () => {
    try {
      if (isYtReady()) {
        ytPlayerRef.current.pauseVideo?.();
        ytPlayerRef.current.stopVideo?.();
      }
    } catch {}
  };

  /** Pre-loads & decodes the next track into Standby Deck silently in background */
    if (!nextInfo?.track) return false;
    const nextTrack = nextInfo.track;

    }
    const controller = new AbortController();

    try {
      const resolved = await resolveDirectAudioForTrack(nextTrack, { timeoutMs: 3800 });
      if (controller.signal.aborted || !resolved?.url) return false;
      if (!ctx) return false;
      const decoded = await fetchAndDecodeAudioBuffer(resolved.url, ctx, {
        signal: controller.signal,
        timeoutMs: 14000,
      });
      if (controller.signal.aborted) return false;
      return true;
    } catch {
      return false;
    }
  };

  const hardRecoverActiveTrack = (resumeSeconds = null) => {
    const store = usePlayerStore.getState();
    const active = store.currentTrack;
    if (!active) return;

    const targetSec = Math.max(
      0,
      typeof resumeSeconds === 'number' && Number.isFinite(resumeSeconds)
        ? resumeSeconds
        : lastGoodTimeRef.current || useProgressStore.getState().currentTime || 0
    );
    stallCountRef.current = 0;

    if (active.videoId && isYtReady()) {
      loadedTrackKeyRef.current = `${active.id}:${store.playTrigger}`;
      loadIntoYouTubeFallback(active, targetSec, true);
    }
  };

  useEffect(() => {
    const onGesture = () => {
    };
    window.addEventListener('touchstart', onGesture, { passive: true });
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });

      const s = usePlayerStore.getState();
      }
    });

    return () => {
      window.removeEventListener('touchstart', onGesture);
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, []);

  useEffect(() => {
    registerSeekHandler((sec) => {
        return;
      }
      try {
        if (usePlayerStore.getState().currentTrack?.videoId && isYtReady()) {
          ytPlayerRef.current.seekTo?.(sec, true);
        }
      } catch {}
    });

    registerReloadHandler(() => {
      recoveryStageRef.current = 0;
      hardRecoverActiveTrack();
    });

    });

        const s = usePlayerStore.getState();
        return;
      }
      stopYouTubeCleanly();
      s.setPlaying(false);
        volume: s.volume,
        isMuted: s.isMuted,
        playbackRate: 1,
      });
      if (started) {
      }
    });

        try {
        stopYouTubeCleanly();
        const arrayBuf = await file.arrayBuffer();
        const decoded = await new Promise((resolve, reject) => {
          const p = ctx.decodeAudioData(arrayBuf.slice(0), resolve, reject);
          if (p && typeof p.then === 'function') p.then(resolve, reject);
        });
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
        showToast(`Đã nạp "${cleanTitle}" vào Deck ${deckIdx === 0 ? 'A' : 'B'}`, 'success');
      } catch {
        showToast('Không thể giải mã tệp âm thanh này (hãy chọn file MP3, M4A hoặc WAV).', 'error');
      }
    });

        const store = usePlayerStore.getState();
        showToast(
          'info'
        );
        return false;
      }

        showToast(`Đang nạp bài "${nextInfo.track.title}" vào Deck nhận...`, 'info');
        if (!ready) {
          showToast('Bài kế tiếp chưa có luồng Direct Audio, chuyển bài thường...', 'info');
          return false;
        }
      }

        durationSec: durSec,
        isDemo: false,
        commitNext: true,
      });
      if (started) {
      }
      return started;
    });

    return () => {
      registerReloadHandler(null);
                    };
  }, []);

  // Initialize single YouTube IFrame Player once at root (24/7 unbreakable fallback)
  useEffect(() => {
    let mounted = true;
    loadYouTubeIframeApi()
      .then((YT) => {
        if (!mounted || ytPlayerRef.current) return;
        const validOrigin =
          window.location.origin.startsWith('http://') || window.location.origin.startsWith('https://')
            ? window.location.origin
            : undefined;

        ytPlayerRef.current = new YT.Player('aurora-yt-player', {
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
              ytReadyRef.current = true;
              try {
                const iframe = e.target.getIframe?.();
                if (iframe) {
                  iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
                }
                const store = usePlayerStore.getState();
                applyYtVolume(e.target, store.volume, store.isMuted);
                e.target.setPlaybackRate?.(store.playbackRate || 1);

                const active = store.currentTrack;
                  const startSec = store.resumeSeekTime || 0;
                  loadedTrackKeyRef.current = `${active.id}:${store.playTrigger}`;
                  if (store.isPlaying) {
                    store.consumeResumeSeekTime();
                  } else {
                    e.target.cueVideoById({
                      videoId: active.videoId,
                      startSeconds: startSec,
                      suggestedQuality: 'small',
                    });
                  }
                }
              } catch {}
            },
            onStateChange: (e) => {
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
                store.setPlaying(false);
                store.setBuffering(false);
              } else if (e.data === YTState.BUFFERING) {
                store.setBuffering(true);
              } else if (e.data === YTState.ENDED) {
                stallCountRef.current = 0;
                store.nextTrack(true);
              }
            },
            onError: (e) => {
              const code = e.data;
              stallCountRef.current = 0;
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
      })
      .catch(() => {
        usePlayerStore
          .getState()
          .setPlayerError('Không tải được trình phát YouTube. Hãy kiểm tra kết nối mạng rồi tải lại.');
      });

    return () => {
      mounted = false;
    };
  }, []);

  // Load track when currentTrack or playTrigger changes
  useEffect(() => {
    if (!currentTrack) return;
    const key = `${currentTrack.id}:${playTrigger}`;
    stallCountRef.current = 0;
    recoveryStageRef.current = 0;
    lastGoodTimeRef.current = 0;

    if (loadedTrackKeyRef.current !== key) {
      loadedTrackKeyRef.current = key;
      const store = usePlayerStore.getState();
      const startSec = store.consumeResumeSeekTime();
      if (store.isPlaying) {
      } else if (currentTrack.videoId && isYtReady()) {
        loadIntoYouTubeFallback(currentTrack, startSec, false);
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

      if (isPlaying) {
      } else {
      }
      return;
    }

      const store = usePlayerStore.getState();
      const ytState = isYtReady() ? ytPlayerRef.current.getPlayerState?.() : -1;
      if (ytState === -1 || ytState === 5) {
        const startSec = store.consumeResumeSeekTime();
        const key = `${currentTrack.id}:${store.playTrigger}`;
        loadedTrackKeyRef.current = key;
        return;
      }
    }

    if (currentTrack.videoId && isYtReady()) {
      try {
        const state = ytPlayerRef.current.getPlayerState?.();
        if (isPlaying && state !== 1) {
          const store = usePlayerStore.getState();
          applyYtVolume(ytPlayerRef.current, store.volume, store.isMuted);
          const resumeSec = store.consumeResumeSeekTime();
          if (resumeSec > 0 && (state === -1 || state === 5)) {
            ytPlayerRef.current.loadVideoById({
              videoId: currentTrack.videoId,
              startSeconds: resumeSec,
              suggestedQuality: 'small',
            });
          } else {
            ytPlayerRef.current.playVideo?.();
          }
        }
        if (!isPlaying && (state === 1 || state === 3)) {
          ytPlayerRef.current.pauseVideo?.();
        }
      } catch {}
    }
  }, [isPlaying, currentTrack?.id]);

  // Sync Master Volume, Mute, PlaybackRate, Curve & Bass Swap
  useEffect(() => {
      volume,
      isMuted,
      playbackRate: playbackRate || 1,
    });
    try {
        applyYtVolume(ytPlayerRef.current, volume, isMuted);
        ytPlayerRef.current.setPlaybackRate?.(playbackRate || 1);
      }
    } catch {}

  useEffect(() => {
    const intervalMs = afkMode ? 800 : isFullScreen ? 200 : 350;
    let tickCounter = 0;

    const syncProgressOnce = () => {
      const store = usePlayerStore.getState();
      const active = store.currentTrack;
      if (!active || !store.isPlaying) return;

      tickCounter += 1;

      try {
        // --- BRANCH 1: TRUE WEB AUDIO MIXXX MODE (iOS Safari + Android + PC) ---

          if (!document.hidden && dur > 0) {
            useProgressStore.getState().setProgress(cur, dur);
          }

          const triggerPointSec = mixSec + outroTrim;
          const trackTriggerKey = `${active.id}:${store.currentIndex}`;

          if (
            dur >= triggerPointSec + 6 &&
          ) {
            const remaining = (dur - cur) / (store.playbackRate || 1);
            const nextInfo = store.peekNextTrack();

            if (nextInfo?.track) {
              // 1. Pre-load & decode next track 18 seconds before crossfade starts
              if (remaining <= triggerPointSec + 18) {
              }
              if (
                remaining <= triggerPointSec &&
                remaining > 0.6 &&
              ) {
                  durationSec: mixSec,
                  isDemo: false,
                  commitNext: true,
                });
              }
            }
          }

          if (tickCounter % Math.max(1, Math.round(5000 / intervalMs)) === 0) {
            persistPlayerSession(store, cur);
          }
          return;
        }

        // --- BRANCH 2: YOUTUBE IFRAME 24/7 FALLBACK ---
          const loadedVid = ytPlayerRef.current.getVideoData?.()?.video_id;
          const isVideoMismatch = Boolean(loadedVid && loadedVid !== active.videoId);

          if (isVideoMismatch) {
            stallCountRef.current += intervalMs;
            if (stallCountRef.current >= 3200) {
              hardRecoverActiveTrack(0);
            }
            return;
          }

          const cur = ytPlayerRef.current.getCurrentTime?.() || 0;
          const dur = ytPlayerRef.current.getDuration?.() || active.durationSeconds || 0;
          const state = ytPlayerRef.current.getPlayerState?.();
          const progressed = Math.abs(cur - lastProgressTimeRef.current) >= 0.03;

          if (state === 1 && progressed) {
            stallCountRef.current = 0;
            recoveryStageRef.current = 0;
            lastGoodTimeRef.current = cur;
            if (store.isBuffering) store.setBuffering(false);
          } else if (state === 3 || state === -1 || state === 5 || (state === 1 && !progressed)) {
            stallCountRef.current += intervalMs;
            if (stallCountRef.current >= 2500 && recoveryStageRef.current < 1) {
              recoveryStageRef.current = 1;
              ytPlayerRef.current.playVideo?.();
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
    <div
      aria-hidden="true"
      className="fixed bottom-0 right-0 w-[200px] h-[200px] pointer-events-none z-[1] overflow-hidden"
      style={{ opacity: 0.01 }}
    >
      <div id="aurora-yt-player" className="w-full h-full" />
    </div>
  );
}
