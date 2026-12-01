import React, { useEffect, useRef } from 'react';
import {
  persistPlayerSession,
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

function applyPlayerVolume(player, vol, isMuted) {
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

  const playerRef = useRef(null);
  const playerReadyRef = useRef(false);
  const audioRef = useRef(null);
  const loadedTrackKeyRef = useRef('');
  const stallCountRef = useRef(0);
  const recoveryStageRef = useRef(0);
  const lastProgressTimeRef = useRef(0);
  const lastGoodTimeRef = useRef(0);

  const isPlayerReady = () => Boolean(playerReadyRef.current && playerRef.current);

  const hardRecoverActiveTrack = (resumeSeconds = null) => {
    const store = usePlayerStore.getState();
    const active = store.currentTrack;
    if (!active) return;

    stallCountRef.current = 0;

    if (active.videoId && isPlayerReady()) {
      const targetSec = Math.max(
        0,
        typeof resumeSeconds === 'number' && Number.isFinite(resumeSeconds)
          ? resumeSeconds
          : lastGoodTimeRef.current || useProgressStore.getState().currentTime || 0
      );
      loadedTrackKeyRef.current = `${active.id}:${store.playTrigger}`;
      try {
        applyPlayerVolume(playerRef.current, store.volume, store.isMuted);
        playerRef.current.setPlaybackRate?.(store.playbackRate || 1);
        playerRef.current.loadVideoById({
          videoId: active.videoId,
          startSeconds: targetSec,
          suggestedQuality: 'small',
        });
      } catch {}
    } else if (active.streamUrl && audioRef.current) {
      const targetSec = audioRef.current.currentTime || 0;
      audioRef.current.src = active.streamUrl;
      audioRef.current.currentTime = targetSec;
      audioRef.current.play().catch(() => {});
    }
  };

  useEffect(() => {
    registerSeekHandler((sec) => {
      try {
        if (usePlayerStore.getState().currentTrack?.videoId && isPlayerReady()) {
          playerRef.current.seekTo?.(sec, true);
        } else if (audioRef.current) {
          audioRef.current.currentTime = sec;
        }
      } catch {}
    });

    registerReloadHandler(() => {
      recoveryStageRef.current = 0;
      hardRecoverActiveTrack();
    });

    return () => {
      registerReloadHandler(null);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    loadYouTubeIframeApi()
      .then((YT) => {
        if (!mounted || playerRef.current) return;
        const validOrigin =
          window.location.origin.startsWith('http://') || window.location.origin.startsWith('https://')
            ? window.location.origin
            : undefined;

        playerRef.current = new YT.Player('aurora-yt-player', {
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
              playerReadyRef.current = true;
              try {
                const iframe = e.target.getIframe?.();
                if (iframe) {
                  iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                  iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
                }
                const store = usePlayerStore.getState();
                applyPlayerVolume(e.target, store.volume, store.isMuted);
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
      if (isPlayerReady() && loadedTrackKeyRef.current !== key) {
        loadedTrackKeyRef.current = key;
        const store = usePlayerStore.getState();
        const startSec = store.consumeResumeSeekTime();
        try {
          applyPlayerVolume(playerRef.current, store.volume, store.isMuted);
          playerRef.current.setPlaybackRate?.(store.playbackRate || 1);
          if (store.isPlaying) {
            playerRef.current.loadVideoById({
              videoId: currentTrack.videoId,
              startSeconds: startSec,
              suggestedQuality: 'small',
            });
          } else {
            playerRef.current.cueVideoById({
              videoId: currentTrack.videoId,
              startSeconds: startSec,
              suggestedQuality: 'small',
            });
          }
        } catch {}
      }
    } else if (currentTrack.streamUrl && audioRef.current) {
      try {
        playerRef.current?.stopVideo?.();
      } catch {}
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
    if (currentTrack.videoId && isPlayerReady()) {
      try {
        const state = playerRef.current.getPlayerState?.();
        if (isPlaying && state !== 1) {
          const store = usePlayerStore.getState();
          applyPlayerVolume(playerRef.current, store.volume, store.isMuted);
          const resumeSec = store.consumeResumeSeekTime();
          if (resumeSec > 0 && (state === -1 || state === 5)) {
            playerRef.current.loadVideoById({
              videoId: currentTrack.videoId,
              startSeconds: resumeSec,
              suggestedQuality: 'small',
            });
          } else {
            playerRef.current.playVideo?.();
          }
        }
        if (!isPlaying && (state === 1 || state === 3)) {
          playerRef.current.pauseVideo?.();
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
    try {
      if (isPlayerReady()) {
        applyPlayerVolume(playerRef.current, volume, isMuted);
      }
      if (audioRef.current) {
        audioRef.current.volume = isMuted ? 0 : volume / 100;
      }
    } catch {}
  }, [volume, isMuted]);

  useEffect(() => {
    try {
      if (isPlayerReady()) {
        playerRef.current.setPlaybackRate?.(playbackRate || 1);
      }
      if (audioRef.current) {
        audioRef.current.playbackRate = playbackRate || 1;
      }
    } catch {}
  }, [playbackRate, currentTrack?.id]);

  useEffect(() => {
    const intervalMs = afkMode ? 800 : isFullScreen ? 200 : 350;
    let tickCounter = 0;

    const syncProgressOnce = () => {
      const store = usePlayerStore.getState();
      const active = store.currentTrack;
      if (!active || !store.isPlaying) return;

      tickCounter += 1;

      try {
        if (active.videoId && isPlayerReady()) {
          const loadedVid = playerRef.current.getVideoData?.()?.video_id;
          const isVideoMismatch = Boolean(loadedVid && loadedVid !== active.videoId);

          if (isVideoMismatch) {
            stallCountRef.current += intervalMs;
            if (stallCountRef.current >= 3200) {
              hardRecoverActiveTrack(0);
            }
            return;
          }

          const cur = playerRef.current.getCurrentTime?.() || 0;
          const dur = playerRef.current.getDuration?.() || active.durationSeconds || 0;
          const state = playerRef.current.getPlayerState?.();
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
              playerRef.current.playVideo?.();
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
        className="fixed bottom-0 right-0 w-[200px] h-[200px] pointer-events-none z-[1] overflow-hidden"
        style={{ opacity: 0.01 }}
      >
        <div id="aurora-yt-player" className="w-full h-full" />
      </div>
    </>
  );
}
