import React, { useEffect, useRef } from 'react';
import { registerSeekHandler, usePlayerStore } from '../stores/usePlayerStore';
import { useProgressStore } from '../stores/useProgressStore';

let ytApiPromise = null;
function loadYouTubeIframeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve) => {
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prev) prev();
      resolve(window.YT);
    };
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

export default function PlayerEngine() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const playTrigger = usePlayerStore((s) => s.playTrigger);
  const afkMode = usePlayerStore((s) => s.afkMode);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const sleepTimerEnd = usePlayerStore((s) => s.sleepTimerEnd);

  const ytPlayerRef = useRef(null);
  const ytReadyRef = useRef(false);
  const audioRef = useRef(null);

  // Register unified seek handler
  useEffect(() => {
    registerSeekHandler((sec) => {
      if (usePlayerStore.getState().currentTrack?.videoId && ytReadyRef.current && ytPlayerRef.current) {
        ytPlayerRef.current.seekTo(sec, true);
      } else if (audioRef.current) {
        audioRef.current.currentTime = sec;
      }
    });
  }, []);

  // Initialize YouTube IFrame Player once at root (never unmounts when switching to AFK mode!)
  useEffect(() => {
    let mounted = true;
    loadYouTubeIframeApi().then((YT) => {
      if (!mounted || ytPlayerRef.current) return;
      const validOrigin =
        window.location.origin.startsWith('http://') || window.location.origin.startsWith('https://')
          ? window.location.origin
          : undefined;

      ytPlayerRef.current = new YT.Player('aurora-yt-iframe', {
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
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
            const iframe = e.target.getIframe();
            if (iframe) iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
            e.target.setVolume(usePlayerStore.getState().volume);
            const active = usePlayerStore.getState().currentTrack;
            if (active?.videoId) {
              e.target.loadVideoById({
                videoId: active.videoId,
                suggestedQuality: 'small',
              });
            }
          },
          onStateChange: (e) => {
            const YTState = window.YT?.PlayerState;
            if (!YTState) return;
            if (e.data === YTState.PLAYING) {
              usePlayerStore.getState().setPlaying(true);
              usePlayerStore.getState().setBuffering(false);
              usePlayerStore.getState().setPlayerError(null);
              try {
                // Keep hidden video decoding minimal since Aurora is audio-only
                e.target.setPlaybackQuality?.('small');
              } catch {}
            } else if (e.data === YTState.PAUSED) {
              usePlayerStore.getState().setPlaying(false);
            } else if (e.data === YTState.BUFFERING) {
              usePlayerStore.getState().setBuffering(true);
            } else if (e.data === YTState.ENDED) {
              usePlayerStore.getState().nextTrack(true);
            }
          },
          onError: (e) => {
            const code = e.data;
            usePlayerStore.getState().setBuffering(false);
            if (code === 153) {
              usePlayerStore
                .getState()
                .setPlayerError(
                  'Lỗi YouTube 153: Môi trường xem trước đang chặn HTTP Referer. Hãy chạy trên localhost hoặc domain HTTPS.'
                );
            } else if (code === 100 || code === 101 || code === 150) {
              usePlayerStore
                .getState()
                .setPlayerError(`Video này không cho phép nhúng (mã ${code}). Đang chuyển bài kế tiếp...`);
              setTimeout(() => usePlayerStore.getState().nextTrack(true), 1600);
            } else {
              usePlayerStore.getState().setPlayerError(`Không thể phát bài hát này (mã ${code}).`);
            }
          },
        },
      });
    });

    return () => {
      mounted = false;
    };
  }, []);

  // Load new track on change
  useEffect(() => {
    if (!currentTrack) return;
    if (currentTrack.videoId) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
      }
      if (ytReadyRef.current && ytPlayerRef.current) {
        ytPlayerRef.current.loadVideoById({
          videoId: currentTrack.videoId,
          suggestedQuality: 'small',
        });
      }
    } else if (currentTrack.streamUrl && audioRef.current) {
      if (ytReadyRef.current && ytPlayerRef.current?.stopVideo) {
        ytPlayerRef.current.stopVideo();
      }
      audioRef.current.src = currentTrack.streamUrl;
      audioRef.current.play().catch(() => {});
    }

    // Update browser tab title so user sees current track even when minimized / AFK
    document.title = `${currentTrack.title} • ${currentTrack.artist} | Aurora Music`;

    // Update OS Media Session metadata
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || 'Aurora Music',
        artwork: currentTrack.thumbnail ? [{ src: currentTrack.thumbnail, sizes: '512x512', type: 'image/jpeg' }] : [],
      });
      navigator.mediaSession.setActionHandler('play', () => usePlayerStore.getState().setPlaying(true));
      navigator.mediaSession.setActionHandler('pause', () => usePlayerStore.getState().setPlaying(false));
      navigator.mediaSession.setActionHandler('nexttrack', () => usePlayerStore.getState().nextTrack(false));
      navigator.mediaSession.setActionHandler('previoustrack', () => usePlayerStore.getState().prevTrack());
    }
  }, [currentTrack?.id, playTrigger]);

  // Sync play/pause state
  useEffect(() => {
    if (!currentTrack) return;
    if (currentTrack.videoId && ytReadyRef.current && ytPlayerRef.current) {
      const state = ytPlayerRef.current.getPlayerState?.();
      if (isPlaying && state !== 1) ytPlayerRef.current.playVideo?.();
      if (!isPlaying && state === 1) ytPlayerRef.current.pauseVideo?.();
    } else if (audioRef.current && currentTrack.streamUrl) {
      if (isPlaying) audioRef.current.play().catch(() => {});
      else audioRef.current.pause();
    }
  }, [isPlaying, currentTrack?.id]);

  // Sync volume & mute
  useEffect(() => {
    const vol = isMuted ? 0 : volume;
    if (ytReadyRef.current && ytPlayerRef.current?.setVolume) {
      ytPlayerRef.current.setVolume(vol);
    }
    if (audioRef.current) {
      audioRef.current.volume = vol / 100;
    }
  }, [volume, isMuted]);

  // Adaptive low-CPU progress polling:
  // - 0 updates when tab is hidden / minimized
  // - 1000ms in AFK Minimal Mode
  // - 500ms in Normal Mode
  useEffect(() => {
    const intervalMs = afkMode ? 1000 : 500;

    const syncProgressOnce = () => {
      if (document.hidden) return;
      const active = usePlayerStore.getState().currentTrack;
      if (!active || !usePlayerStore.getState().isPlaying) return;
      if (active.videoId && ytReadyRef.current && ytPlayerRef.current?.getCurrentTime) {
        const cur = ytPlayerRef.current.getCurrentTime() || 0;
        const dur = ytPlayerRef.current.getDuration() || active.durationSeconds || 0;
        useProgressStore.getState().setProgress(cur, dur);
      } else if (audioRef.current) {
        useProgressStore
          .getState()
          .setProgress(audioRef.current.currentTime || 0, audioRef.current.duration || active.durationSeconds || 0);
      }
    };

    const timer = setInterval(syncProgressOnce, intervalMs);
    const onVisibility = () => {
      if (!document.hidden) syncProgressOnce();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [afkMode]);

  // Sleep Timer watcher (runs only when timed sleep is active)
  useEffect(() => {
    if (sleepTimerMode !== 'time' || !sleepTimerEnd) return;
    const timer = setInterval(() => {
      if (Date.now() >= sleepTimerEnd) {
        usePlayerStore.getState().setPlaying(false);
        usePlayerStore.getState().clearSleepTimer();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [sleepTimerMode, sleepTimerEnd]);

  return (
    <>
      <audio
        ref={audioRef}
        onPlaying={() => {
          usePlayerStore.getState().setPlaying(true);
          usePlayerStore.getState().setBuffering(false);
        }}
        onPause={() => usePlayerStore.getState().setPlaying(false)}
        onEnded={() => usePlayerStore.getState().nextTrack(true)}
        onError={() => usePlayerStore.getState().setPlayerError('Không thể tải luồng âm thanh.')}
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
