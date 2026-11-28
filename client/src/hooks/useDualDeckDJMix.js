// client/src/hooks/useDualDeckDJMix.js
import { useRef, useEffect, useCallback, useState } from 'react';

/**
 * Dual-Deck YouTube IFrame DJ Mix Engine:
 * - 2 đầu phát YouTube song song (Deck A & Deck B) phát chồng âm thanh liền mạch.
 * - Đường cong Equal-Power (cos / sin) chuẩn bàn DJ, không hụt âm lượng giữa chừng.
 * - Tự nạp trước (cueVideoById) bài kế tiếp sớm 8 giây để không bị khựng mạng.
 */
export function useDualDeckDJMix({
  deckAElementId = 'yt-deck-a',
  deckBElementId = 'yt-deck-b',
  userVolume = 100,
  mixDurationSec = 6,
  djMixEnabled = true,
  peekNextTrack,
  advanceNext,
  onTrackActivated,
  onTimeUpdate,
  onPlayStateChange,
}) {
  const [isReady, setIsReady] = useState(false);

  const decksRef = useRef([null, null]);
  const activeIdxRef = useRef(0);
  const isMixingRef = useRef(false);
  const cuedVideoIdRef = useRef(null);
  const rafRef = useRef(null);
  const pollRef = useRef(null);

  const configRef = useRef({
    userVolume,
    mixDurationSec,
    djMixEnabled,
    peekNextTrack,
    advanceNext,
    onTrackActivated,
    onTimeUpdate,
    onPlayStateChange,
  });

  useEffect(() => {
    configRef.current = {
      userVolume,
      mixDurationSec,
      djMixEnabled,
      peekNextTrack,
      advanceNext,
      onTrackActivated,
      onTimeUpdate,
      onPlayStateChange,
    };

    if (!isMixingRef.current) {
      decksRef.current[activeIdxRef.current]?.setVolume?.(userVolume);
    }
  }, [userVolume, mixDurationSec, djMixEnabled, peekNextTrack, advanceNext, onTrackActivated, onTimeUpdate, onPlayStateChange]);

  const cancelMixAnimation = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    isMixingRef.current = false;
  }, []);

  const playTrackImmediate = useCallback((track, direction = 'next', playbackRate = 1) => {
    if (!track) return;
    cancelMixAnimation();

    const active = decksRef.current[activeIdxRef.current];
    const standby = decksRef.current[1 - activeIdxRef.current];
    const videoId = track.videoId || track.id;

    try {
      standby?.stopVideo?.();
      standby?.setVolume?.(0);
    } catch {}

    cuedVideoIdRef.current = null;

    if (active?.loadVideoById) {
      active.setVolume(configRef.current.userVolume);
      active.loadVideoById({ videoId, startSeconds: 0 });
      try {
        active.setPlaybackRate(playbackRate);
      } catch {}
    }

    configRef.current.onTrackActivated?.(track, direction);
  }, [cancelMixAnimation]);

  const startDJCrossfade = useCallback((nextTrack) => {
    if (isMixingRef.current || !nextTrack) return;
    isMixingRef.current = true;

    const outgoingIdx = activeIdxRef.current;
    const incomingIdx = 1 - outgoingIdx;
    const outgoing = decksRef.current[outgoingIdx];
    const incoming = decksRef.current[incomingIdx];
    const nextVideoId = nextTrack.videoId || nextTrack.id;

    if (!outgoing || !incoming) {
      isMixingRef.current = false;
      return;
    }

    const maxVol = configRef.current.userVolume;
    const durationMs = Math.max(2000, configRef.current.mixDurationSec * 1000);

    const confirmedTrack = configRef.current.advanceNext?.(false);
    if (!confirmedTrack) {
      isMixingRef.current = false;
      return;
    }

    incoming.setVolume(0);
    if (cuedVideoIdRef.current === nextVideoId) {
      incoming.playVideo();
    } else {
      incoming.loadVideoById({ videoId: nextVideoId, startSeconds: 0 });
    }

    activeIdxRef.current = incomingIdx;
    cuedVideoIdRef.current = null;
    configRef.current.onTrackActivated?.(confirmedTrack, 'next');

    const startTime = performance.now();
    const step = (now) => {
      const t = Math.min((now - startTime) / durationMs, 1);
      const outVol = Math.round(Math.cos(t * 0.5 * Math.PI) * maxVol);
      const inVol = Math.round(Math.sin(t * 0.5 * Math.PI) * maxVol);

      try {
        outgoing.setVolume(Math.max(0, outVol));
        incoming.setVolume(Math.min(maxVol, inVol));
      } catch {}

      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        isMixingRef.current = false;
        try {
          outgoing.stopVideo();
          outgoing.setVolume(0);
        } catch {}
      }
    };

    rafRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    let mounted = true;
    let readyCount = 0;

    const initPlayers = () => {
      if (!window.YT?.Player || !mounted) return;

      const createPlayer = (elementId, deckIndex) =>
        new window.YT.Player(elementId, {
          height: '1',
          width: '1',
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            playsinline: 1,
            rel: 0,
          },
          events: {
            onReady: () => {
              readyCount += 1;
              if (readyCount === 2 && mounted) setIsReady(true);
            },
            onStateChange: (event) => {
              if (deckIndex !== activeIdxRef.current) return;
              const state = event.data;

              if (state === window.YT.PlayerState.PLAYING) {
                configRef.current.onPlayStateChange?.(true);
              } else if (state === window.YT.PlayerState.PAUSED) {
                configRef.current.onPlayStateChange?.(false);
              } else if (state === window.YT.PlayerState.ENDED) {
                if (!isMixingRef.current) {
                  const next = configRef.current.advanceNext?.(false);
                  if (next) playTrackImmediate(next, 'next');
                  else configRef.current.onPlayStateChange?.(false);
                }
              }
            },
            onError: () => {
              if (deckIndex !== activeIdxRef.current) return;
              const next = configRef.current.advanceNext?.(false);
              if (next) playTrackImmediate(next, 'next');
            },
          },
        });

      decksRef.current[0] = createPlayer(deckAElementId, 0);
      decksRef.current[1] = createPlayer(deckBElementId, 1);
    };

    if (window.YT?.Player) {
      initPlayers();
    } else {
      const prevCallback = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevCallback?.();
        initPlayers();
      };
      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.body.appendChild(tag);
      }
    }

    return () => {
      mounted = false;
      cancelMixAnimation();
      clearInterval(pollRef.current);
      decksRef.current.forEach((p) => {
        try {
          p?.destroy?.();
        } catch {}
      });
    };
  }, [deckAElementId, deckBElementId, playTrackImmediate, cancelMixAnimation]);

  useEffect(() => {
    if (!isReady) return;

    pollRef.current = setInterval(() => {
      const active = decksRef.current[activeIdxRef.current];
      const standby = decksRef.current[1 - activeIdxRef.current];
      if (!active?.getCurrentTime || !active?.getDuration) return;

      const state = active.getPlayerState?.();
      if (state !== window.YT?.PlayerState?.PLAYING) return;

      const currentTime = active.getCurrentTime() || 0;
      const duration = active.getDuration() || 0;
      configRef.current.onTimeUpdate?.({ currentTime, duration });

      const { djMixEnabled: enabled, mixDurationSec: mixSec, peekNextTrack: peek } = configRef.current;
      if (!enabled || mixSec <= 0 || isMixingRef.current || duration < mixSec * 2 + 4) return;

      const remaining = duration - currentTime;
      const nextInfo = peek?.();
      if (!nextInfo?.track) return;

      const nextVideoId = nextInfo.track.videoId || nextInfo.track.id;

      if (remaining <= mixSec + 8 && cuedVideoIdRef.current !== nextVideoId) {
        cuedVideoIdRef.current = nextVideoId;
        try {
          standby?.setVolume?.(0);
          standby?.cueVideoById?.({ videoId: nextVideoId, startSeconds: 0 });
        } catch {}
      }

      if (remaining <= mixSec && remaining > 0.3) {
        startDJCrossfade(nextInfo.track);
      }
    }, 250);

    return () => clearInterval(pollRef.current);
  }, [isReady, startDJCrossfade]);

  const togglePlayPause = useCallback(() => {
    const active = decksRef.current[activeIdxRef.current];
    if (!active?.getPlayerState) return;
    if (active.getPlayerState() === window.YT?.PlayerState?.PLAYING) {
      cancelMixAnimation();
      decksRef.current[1 - activeIdxRef.current]?.pauseVideo?.();
      active.pauseVideo();
    } else {
      active.playVideo();
    }
  }, [cancelMixAnimation]);

  const seekTo = useCallback((seconds) => {
    cancelMixAnimation();
    decksRef.current[activeIdxRef.current]?.seekTo?.(seconds, true);
  }, [cancelMixAnimation]);

  const setPlaybackRate = useCallback((rate) => {
    decksRef.current.forEach((p) => {
      try {
        p?.setPlaybackRate?.(rate);
      } catch {}
    });
  }, []);

  return {
    isReady,
    playTrackImmediate,
    togglePlayPause,
    seekTo,
    setPlaybackRate,
    cancelMixAnimation,
  };
}
