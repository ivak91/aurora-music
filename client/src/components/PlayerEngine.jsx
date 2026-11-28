import React, { useEffect, useRef } from 'react';
import {
  persistPlayerSession,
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

  const ytPlayerRef = useRef(null);
  const ytReadyRef = useRef(false);
  const audioRef = useRef(null);
  const loadedTrackKeyRef = useRef('');
  const stallCountRef = useRef(0);
  const lastProgressTimeRef = useRef(0);

  // Register unified seek handler
  useEffect(() => {
    registerSeekHandler((sec) => {
      try {
        if (usePlayerStore.getState().currentTrack?.videoId && ytReadyRef.current && ytPlayerRef.current) {
          ytPlayerRef.current.seekTo?.(sec, true);
        } else if (audioRef.current) {
          audioRef.current.currentTime = sec;
        }
      } catch {}
    });
  }, []);

  // Initialize YouTube IFrame Player once at root
  useEffect(() => {
    let mounted = true;
    loadYouTubeIframeApi()
      .then((YT) => {
        if (!mounted || ytPlayerRef.current) return;
        const validOrigin =
          window.location.origin.startsWith('http://') || window.location.origin.startsWith('https://')
            ? window.location.origin
            : undefined;

        ytPlayerRef.current = new YT.Player('aurora-yt-iframe', {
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
              ytReadyRef.current = true;
              try {
                const iframe = e.target.getIframe?.();
                if (iframe) iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                const store = usePlayerStore.getState();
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
                    // Cue restored session cleanly without triggering blocked autoplay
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

  // Load new track on change
  useEffect(() => {
    if (!currentTrack) return;
    const key = `${currentTrack.id}:${playTrigger}`;
    stallCountRef.current = 0;

    if (currentTrack.videoId) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
      }
      if (ytReadyRef.current && ytPlayerRef.current && loadedTrackKeyRef.current !== key) {
        loadedTrackKeyRef.current = key;
        const store = usePlayerStore.getState();
        const startSec = store.consumeResumeSeekTime();
        try {
          if (store.isPlaying) {
            ytPlayerRef.current.loadVideoById({
              videoId: currentTrack.videoId,
              startSeconds: startSec,
              suggestedQuality: 'small',
            });
          } else {
            ytPlayerRef.current.cueVideoById({
              videoId: currentTrack.videoId,
              startSeconds: startSec,
              suggestedQuality: 'small',
            });
          }
        } catch {}
      }
    } else if (currentTrack.streamUrl && audioRef.current) {
      if (ytReadyRef.current && ytPlayerRef.current?.stopVideo) {
        try {
          ytPlayerRef.current.stopVideo();
        } catch {}
      }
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

  // Sync play/pause state
  useEffect(() => {
    if (!currentTrack) return;
    if (currentTrack.videoId && ytReadyRef.current && ytPlayerRef.current) {
      try {
        const state = ytPlayerRef.current.getPlayerState?.();
        if (isPlaying && state !== 1) {
          const resumeSec = usePlayerStore.getState().consumeResumeSeekTime();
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
      if (ytReadyRef.current && ytPlayerRef.current?.setVolume) {
        ytPlayerRef.current.setVolume(vol);
      }
      if (audioRef.current) {
        audioRef.current.volume = vol / 100;
      }
    } catch {}
  }, [volume, isMuted]);

  // Sync playback rate (0.75x - 2x)
  useEffect(() => {
    try {
      if (ytReadyRef.current && ytPlayerRef.current?.setPlaybackRate) {
        ytPlayerRef.current.setPlaybackRate(playbackRate || 1);
      }
      if (audioRef.current) {
        audioRef.current.playbackRate = playbackRate || 1;
      }
    } catch {}
  }, [playbackRate, currentTrack?.id]);

  // Adaptive low-CPU progress polling + Anti-Freeze Buffering Watchdog
  useEffect(() => {
    const intervalMs = afkMode ? 1000 : 500;
    let tickCounter = 0;

    const syncProgressOnce = () => {
      const store = usePlayerStore.getState();
      const active = store.currentTrack;
      if (!active || !store.isPlaying) return;

      tickCounter += 1;

      try {
        if (active.videoId && ytReadyRef.current && ytPlayerRef.current?.getCurrentTime) {
          const cur = ytPlayerRef.current.getCurrentTime() || 0;
          const dur = ytPlayerRef.current.getDuration() || active.durationSeconds || 0;
          const state = ytPlayerRef.current.getPlayerState?.();

          // Watchdog: detect if player is stuck in BUFFERING/UNSTARTED with frozen time
          if (state === 3 || state === -1) {
            if (Math.abs(cur - lastProgressTimeRef.current) < 0.05) {
              stallCountRef.current += intervalMs;
              if (stallCountRef.current >= 10000 && stallCountRef.current < 11200) {
                // Soft recovery nudge at 10s
                ytPlayerRef.current.playVideo?.();
              } else if (stallCountRef.current >= 18000) {
                // Hard recovery at 18s: reload or skip so it never hangs forever
                stallCountRef.current = 0;
                showToast('Bài hát tải quá lâu, đang tự khôi phục...', 'info');
                if (store.queue.length > 1) {
                  store.nextTrack(true);
                } else {
                  ytPlayerRef.current.loadVideoById({
                    videoId: active.videoId,
                    startSeconds: cur,
                    suggestedQuality: 'small',
                  });
                }
              }
            }
          } else {
            stallCountRef.current = 0;
          }
          lastProgressTimeRef.current = cur;

          // Auto-Mix Smooth Transition: gentle fade-in (first 2s) & fade-out (last 3.5s)
          if (store.autoMixTransition && !store.isMuted && dur > 15) {
            const baseVol = store.volume ?? 85;
            let factor = 1;
            if (cur < 2.0) {
              factor = Math.max(0.2, cur / 2.0);
            } else if (dur - cur <= 3.5 && dur - cur >= 0) {
              factor = Math.max(0.15, (dur - cur) / 3.5);
            }
            const targetVol = Math.round(baseVol * factor);
            ytPlayerRef.current.setVolume?.(targetVol);
          }

          if (!document.hidden) {
            useProgressStore.getState().setProgress(cur, dur);
          }

          // Persist current timestamp every ~5 seconds
          if (tickCounter % Math.round(5000 / intervalMs) === 0) {
            persistPlayerSession(store, cur);
          }
        } else if (audioRef.current) {
          const cur = audioRef.current.currentTime || 0;
          const dur = audioRef.current.duration || active.durationSeconds || 0;
          if (!document.hidden) {
            useProgressStore.getState().setProgress(cur, dur);
          }
          if (tickCounter % Math.round(5000 / intervalMs) === 0) {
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
      {/* Audio-only hidden YouTube IFrame host (compact 160x90 to minimize video decoder work) */}
      <div
        aria-hidden="true"
        className="fixed -left-[9999px] -top-[9999px] w-[160px] h-[90px] opacity-0 pointer-events-none overflow-hidden -z-50"
      >
        <div id="aurora-yt-iframe" className="w-full h-full" />
      </div>
    </>
  );
}
