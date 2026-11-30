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

const IS_IOS =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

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

/**
 * Perceptually tuned Mixxx Crossfader curves for YouTube IFrame 0..100 volume scale.
 * Guarantees audible, smooth fade-out on Deck A overlapping with smooth fade-in on Deck B.
 */
function computeMixxxCrossfade(t, curve = 'equal_power') {
  const c = Math.max(0, Math.min(1, t));
  if (curve === 'linear') {
    return { outGain: 1 - c, inGain: c };
  }
  if (curve === 'fast_cut') {
    // Mixxx Club / Fast Cut: giữ bài cũ chắc rồi cắt gọn, đẩy bài mới lên dứt khoát
    const outGain = Math.cos(Math.pow(c, 2.0) * 0.5 * Math.PI);
    const inGain = Math.sin(Math.pow(c, 0.5) * 0.5 * Math.PI);
    return { outGain, inGain };
  }
  // Balanced Equal-Power (tuned for YouTube's volume scale so fade-out & overlap are clearly audible)
  return {
    outGain: Math.pow(Math.cos(c * 0.5 * Math.PI), 1.35),
    inGain: Math.pow(Math.sin(c * 0.5 * Math.PI), 1.35),
  };
}

function applyDeckVolume(deck, vol, isMuted) {
  if (!deck) return;
  try {
    const safeVol = Math.max(0, Math.min(100, Math.round(Number(vol) || 0)));
    if (isMuted || safeVol <= 0) {
      deck.setVolume?.(0);
      deck.mute?.();
    } else {
      deck.unMute?.();
      deck.setVolume?.(safeVol);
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

  // Dual-Deck YouTube IFrame Refs (Deck A = 0, Deck B = 1)
  const decksRef = useRef([null, null]);
  const deckReadyRef = useRef([false, false]);
  const activeDeckIdxRef = useRef(0);

  // True 2-Phase Auto DJ Mixxx transition refs
  const isMixingRef = useRef(false);
  const mixArmTimerRef = useRef(null);
  const mixFadeTimerRef = useRef(null);
  const mixNudgeTimerRef = useRef(null);
  const cuedNextVideoIdRef = useRef(null);
  const mixTriggeredForTrackRef = useRef('');

  // Direct Audio fallback & Watchdog refs
  const audioRef = useRef(null);
  const loadedTrackKeyRef = useRef('');
  const stallCountRef = useRef(0);
  const recoveryStageRef = useRef(0); // 0 = healthy, 1 = nudged, 2 = reloaded/deck-flipped
  const lastProgressTimeRef = useRef(0);
  const lastGoodTimeRef = useRef(0);

  const getActiveDeck = () => decksRef.current[activeDeckIdxRef.current];
  const getStandbyDeck = () => decksRef.current[1 - activeDeckIdxRef.current];
  const isActiveDeckReady = () => Boolean(deckReadyRef.current[activeDeckIdxRef.current] && getActiveDeck());

  const clearAllMixTimers = () => {
    if (mixArmTimerRef.current) {
      clearInterval(mixArmTimerRef.current);
      mixArmTimerRef.current = null;
    }
    if (mixFadeTimerRef.current) {
      clearInterval(mixFadeTimerRef.current);
      mixFadeTimerRef.current = null;
    }
    if (mixNudgeTimerRef.current) {
      clearTimeout(mixNudgeTimerRef.current);
      mixNudgeTimerRef.current = null;
    }
  };

  const cancelDJMix = (restoreVolume = true) => {
    clearAllMixTimers();
    const wasMixing = isMixingRef.current;
    isMixingRef.current = false;
    if (wasMixing) {
      usePlayerStore.getState().setCrossfading(false, 0, null);
    }

    const standby = getStandbyDeck();
    if (standby) {
      try {
        standby.setVolume?.(0);
        standby.mute?.();
        standby.stopVideo?.();
      } catch {}
    }

    if (restoreVolume && wasMixing) {
      const store = usePlayerStore.getState();
      applyDeckVolume(getActiveDeck(), store.volume, store.isMuted);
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

      const standbyIdx = 1 - activeDeckIdxRef.current;
      if (deckReadyRef.current[standbyIdx] && decksRef.current[standbyIdx]) {
        try {
          getActiveDeck()?.setVolume?.(0);
          getActiveDeck()?.mute?.();
          getActiveDeck()?.stopVideo?.();
        } catch {}
        activeDeckIdxRef.current = standbyIdx;
      }

      const freshDeck = getActiveDeck();
      if (freshDeck?.loadVideoById) {
        cuedNextVideoIdRef.current = null;
        loadedTrackKeyRef.current = `${active.id}:${store.playTrigger}`;
        try {
          applyDeckVolume(freshDeck, store.volume, store.isMuted);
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
   * Bắt đầu chuyển bài kiểu Auto DJ Mixxx 2 Deck THỰC SỰ:
   * - Giai đoạn 1 (Chuẩn bị): Giữ nguyên âm lượng bài cũ; nạp bài mới vào Deck dự phòng ở trạng thái MUTE + Volume 0
   *   và ĐỢI bài mới thực sự vào trạng thái PLAYING (có tiếng) mới bắt đầu hòa âm -> triệt tiêu lỗi nhảy ngang / bật 100% âm lượng!
   * - Giai đoạn 2 (Hòa âm): Chạy bộ đếm 40ms (hoạt động cả khi thu nhỏ tab) kéo giảm âm lượng Deck cũ và tăng đều Deck mới
   *   cùng lúc theo đường cong Mixxx (Equal-Power / Linear / Fast Cut), chỉ gửi lệnh khi mức âm lượng thay đổi.
   * - Riêng iOS Safari (phần cứng chỉ cho phát 1 iframe): Tự chuyển sang hòa âm nối tiếp (giảm êm bài cũ về 0 -> tăng êm bài mới lên 100%).
   */
  const startDJCrossfade = (nextInfo, durationSecOverride = null, isManualFadeNow = false) => {
    const store = usePlayerStore.getState();
    if (isMixingRef.current || !nextInfo?.track?.videoId) return false;

    const outgoingIdx = activeDeckIdxRef.current;
    const incomingIdx = 1 - outgoingIdx;
    const outgoing = decksRef.current[outgoingIdx];
    const incoming = decksRef.current[incomingIdx];

    if (!outgoing || !incoming || !deckReadyRef.current[incomingIdx]) {
      return false;
    }

    const nextTrack = nextInfo.track;
    const requestedSec =
      typeof durationSecOverride === 'number' && durationSecOverride > 0
        ? durationSecOverride
        : store.djMixDuration || 6;
    const requestedMixMs = Math.max(2000, Math.min(12000, requestedSec * 1000));
    const curveType = store.djMixCurve || 'equal_power';

    isMixingRef.current = true;
    clearAllMixTimers();
    store.setCrossfading(true, 0, 'preparing');

    const finishCrossfade = () => {
      clearAllMixTimers();
      isMixingRef.current = false;
      const finalStore = usePlayerStore.getState();
      finalStore.setCrossfading(false, 0, null);
      try {
        outgoing.setVolume?.(0);
        outgoing.mute?.();
        outgoing.stopVideo?.();
      } catch {}
      applyDeckVolume(incoming, finalStore.volume, finalStore.isMuted);
    };

    // --- NHÁNH RIÊNG CHO iOS SAFARI (2-Stage Fade Out -> Fade In mượt mà, không bị iOS cắt đột ngột) ---
    if (IS_IOS) {
      const outFadeMs = Math.min(3500, Math.max(1500, Math.round(requestedMixMs * 0.45)));
      const inFadeMs = Math.min(4000, Math.max(1500, Math.round(requestedMixMs * 0.55)));
      const outStart = Date.now();
      let lastOutVol = -1;

      mixFadeTimerRef.current = setInterval(() => {
        if (!isMixingRef.current) {
          clearAllMixTimers();
          return;
        }
        const liveStore = usePlayerStore.getState();
        const maxVol = liveStore.isMuted ? 0 : liveStore.volume;
        const tOut = Math.min((Date.now() - outStart) / outFadeMs, 1);
        const outVol = Math.round(Math.pow(1 - tOut, 1.35) * maxVol);
        if (outVol !== lastOutVol) {
          lastOutVol = outVol;
          try {
            outgoing.setVolume?.(Math.max(0, outVol));
          } catch {}
        }
        liveStore.setCrossfading(true, Math.round(tOut * 50), 'mixing');

        if (tOut >= 1) {
          clearInterval(mixFadeTimerRef.current);
          mixFadeTimerRef.current = null;
          try {
            outgoing.setVolume?.(0);
            outgoing.mute?.();
            outgoing.stopVideo?.();
          } catch {}

          // Nạp bài mới vào Deck nhận và tăng êm từ 0 -> maxVol
          activeDeckIdxRef.current = incomingIdx;
          cuedNextVideoIdRef.current = null;
          stallCountRef.current = 0;
          recoveryStageRef.current = 0;
          lastProgressTimeRef.current = 0;
          lastGoodTimeRef.current = 0;
          loadedTrackKeyRef.current = `${nextTrack.id}:${liveStore.playTrigger}`;
          liveStore.commitDJTransition(nextTrack, nextInfo.index);

          try {
            incoming.mute?.();
            incoming.setVolume?.(0);
            incoming.setPlaybackRate?.(liveStore.playbackRate || 1);
            incoming.loadVideoById?.({
              videoId: nextTrack.videoId,
              startSeconds: 0,
              suggestedQuality: 'small',
            });
          } catch {
            finishCrossfade();
            return;
          }

          const armStart = Date.now();
          mixArmTimerRef.current = setInterval(() => {
            if (!isMixingRef.current) {
              clearAllMixTimers();
              return;
            }
            const st = incoming.getPlayerState?.();
            const curT = incoming.getCurrentTime?.() || 0;
            if ((st === 1 && curT >= 0.03) || Date.now() - armStart >= 2600) {
              clearInterval(mixArmTimerRef.current);
              mixArmTimerRef.current = null;
              const sNow = usePlayerStore.getState();
              try {
                incoming.setVolume?.(0);
                if (!sNow.isMuted) incoming.unMute?.();
                incoming.setVolume?.(0);
              } catch {}

              const inStart = Date.now();
              let lastInVol = -1;
              mixFadeTimerRef.current = setInterval(() => {
                if (!isMixingRef.current) {
                  clearAllMixTimers();
                  return;
                }
                const sLive = usePlayerStore.getState();
                const mVol = sLive.isMuted ? 0 : sLive.volume;
                const tIn = Math.min((Date.now() - inStart) / inFadeMs, 1);
                const inVol = Math.round(Math.pow(tIn, 1.15) * mVol);
                if (inVol !== lastInVol) {
                  lastInVol = inVol;
                  try {
                    incoming.setVolume?.(Math.min(100, Math.max(0, inVol)));
                  } catch {}
                }
                sLive.setCrossfading(true, 50 + Math.round(tIn * 50), 'mixing');
                if (tIn >= 1) finishCrossfade();
              }, 40);
            }
          }, 50);
        }
      }, 40);

      return true;
    }

    // --- NHÁNH CHÍNH PC & ANDROID: HÒA ÂM CHỒNG 2 DECK ĐỒNG THỜI (TRUE MIXXX CROSSFADE) ---
    // Bước 1: Khóa tiếng Deck mới (mute + volume 0) và nạp phát ngay để bộ đệm sẵn sàng
    try {
      incoming.mute?.();
      incoming.setVolume?.(0);
      incoming.setPlaybackRate?.(store.playbackRate || 1);
      incoming.loadVideoById?.({
        videoId: nextTrack.videoId,
        startSeconds: 0,
        suggestedQuality: 'small',
      });
      mixNudgeTimerRef.current = setTimeout(() => {
        try {
          if (isMixingRef.current && incoming.getPlayerState?.() !== 1) {
            incoming.mute?.();
            incoming.setVolume?.(0);
            incoming.playVideo?.();
          }
        } catch {}
      }, 550);
    } catch {
      isMixingRef.current = false;
      store.setCrossfading(false, 0, null);
      return false;
    }

    const beginSimultaneousRamp = () => {
      if (!isMixingRef.current) return;
      clearAllMixTimers();

      const liveStore = usePlayerStore.getState();
      const rate = liveStore.playbackRate || 1;
      const outDur = outgoing.getDuration?.() || 0;
      const outCur = outgoing.getCurrentTime?.() || 0;
      const outRemSec = outDur > 0 ? Math.max(0, (outDur - outCur) / rate) : requestedSec;

      // Tự căn thời lượng hòa âm vừa khít trước khi bài cũ hết hẳn để không bao giờ bị cắt ngang
      let effectiveMixMs = requestedMixMs;
      if (!isManualFadeNow && outRemSec > 1.2) {
        effectiveMixMs = Math.min(requestedMixMs, Math.max(2000, Math.round((outRemSec - 0.35) * 1000)));
      } else if (isManualFadeNow && outRemSec > 1.0 && outRemSec < requestedSec) {
        effectiveMixMs = Math.max(1800, Math.round((outRemSec - 0.25) * 1000));
      }

      // Chuyển quyền Deck chính sang Deck mới (Smart Lyrics bắt đầu từ 0:00 chuẩn xác)
      // nhưng Deck cũ VẪN tiếp tục phát và giảm dần âm lượng song song!
      activeDeckIdxRef.current = incomingIdx;
      cuedNextVideoIdRef.current = null;
      stallCountRef.current = 0;
      recoveryStageRef.current = 0;
      lastProgressTimeRef.current = 0;
      lastGoodTimeRef.current = 0;
      loadedTrackKeyRef.current = `${nextTrack.id}:${liveStore.playTrigger}`;
      liveStore.commitDJTransition(nextTrack, nextInfo.index);

      // Ép âm lượng Deck mới về 0 TRƯỚC và SAU khi mở tiếng (chống YouTube tự bật 100%)
      try {
        incoming.setVolume?.(0);
        if (!liveStore.isMuted) {
          incoming.unMute?.();
          outgoing.unMute?.();
        }
        incoming.setVolume?.(0);
      } catch {}

      const fadeStartMs = Date.now();
      let lastOutVol = -1;
      let lastInVol = -1;
      let lastUiPct = -1;
      let unmutedConfirmed = false;

      // Vòng hòa âm 25 bước/giây (setInterval chạy đều cả khi thu nhỏ/đổi tab!)
      mixFadeTimerRef.current = setInterval(() => {
        if (!isMixingRef.current) {
          clearAllMixTimers();
          return;
        }

        const sLive = usePlayerStore.getState();
        const maxVol = sLive.isMuted ? 0 : sLive.volume;
        const t = Math.min((Date.now() - fadeStartMs) / effectiveMixMs, 1);

        const { outGain, inGain } = computeMixxxCrossfade(t, curveType);
        const outVol = Math.round(outGain * maxVol);
        const inVol = Math.round(inGain * maxVol);

        try {
          if (outVol !== lastOutVol) {
            lastOutVol = outVol;
            outgoing.setVolume?.(Math.max(0, outVol));
          }
          if (inVol !== lastInVol) {
            lastInVol = inVol;
            if (!unmutedConfirmed && !sLive.isMuted && inVol > 0) {
              unmutedConfirmed = true;
              incoming.unMute?.();
            }
            incoming.setVolume?.(Math.min(100, Math.max(0, inVol)));
          }
        } catch {}

        const pct = Math.round(t * 100);
        if (pct - lastUiPct >= 5 || pct === 100) {
          lastUiPct = pct;
          sLive.setCrossfading(true, pct, 'mixing');
        }

        if (t >= 1) {
          finishCrossfade();
        }
      }, 40);
    };

    // Bước 2: Đợi Deck mới thực sự vào trạng thái PLAYING (có âm thanh) rồi mới chạy ramp hòa âm
    const armStartMs = Date.now();
    mixArmTimerRef.current = setInterval(() => {
      if (!isMixingRef.current) {
        clearAllMixTimers();
        return;
      }

      try {
        incoming.setVolume?.(0);
        const inState = incoming.getPlayerState?.();
        const inCur = incoming.getCurrentTime?.() || 0;
        const outState = outgoing.getPlayerState?.();
        const outDur = outgoing.getDuration?.() || 0;
        const outCur = outgoing.getCurrentTime?.() || 0;
        const outRem = outDur > 0 ? Math.max(0, outDur - outCur) : 99;
        const elapsedArm = Date.now() - armStartMs;

        const incomingAudioLive = inState === 1 && inCur >= 0.03;
        const outgoingAlmostDone = !isManualFadeNow && (outState === 0 || outRem <= Math.max(2.2, requestedSec - 0.3));
        const armTimedOut = elapsedArm >= 3200;

        if (incomingAudioLive || outgoingAlmostDone || armTimedOut) {
          beginSimultaneousRamp();
        }
      } catch {
        beginSimultaneousRamp();
      }
    }, 50);

    return true;
  };

  // Register unified seek & Mixxx Fade Now handlers
  useEffect(() => {
    registerSeekHandler((sec) => {
      cancelDJMix(true);
      mixTriggeredForTrackRef.current = '';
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
      const quickSec = store.djMixEnabled ? store.djMixDuration : 5;
      return startDJCrossfade(nextInfo, quickSec, true);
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
                    applyDeckVolume(e.target, store.volume, store.isMuted);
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
                    e.target.mute?.();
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
    mixTriggeredForTrackRef.current = '';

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
          applyDeckVolume(activeDeck, store.volume, store.isMuted);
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

  // Sync play/pause state (never interrupt an active DJ crossfade while playing!)
  useEffect(() => {
    if (!currentTrack) return;
    if (isMixingRef.current && isPlaying) return;

    if (currentTrack.videoId && isActiveDeckReady()) {
      const activeDeck = getActiveDeck();
      try {
        const state = activeDeck.getPlayerState?.();
        if (isPlaying && state !== 1) {
          const store = usePlayerStore.getState();
          applyDeckVolume(activeDeck, store.volume, store.isMuted);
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
    try {
      if (!isMixingRef.current && isActiveDeckReady()) {
        applyDeckVolume(getActiveDeck(), volume, isMuted);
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

  // Adaptive low-CPU progress polling + Auto DJ Mixxx Pre-Cue & Trigger + Turbo Anti-Freeze Watchdog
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
            if (!isMixingRef.current) {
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

          // Mixxx Auto DJ Dual-Deck Pre-Cue & Armed Trigger (bù 2s nạp đệm để 2 bài chồng âm lượng thật 100%)
          const outroTrim = Math.max(0, Math.min(10, store.djOutroTrim || 0));
          const mixSec = Math.max(2, Math.min(12, store.djMixDuration || 6));
          const triggerPointSec = mixSec + outroTrim;
          const trackTriggerKey = `${active.id}:${store.currentIndex}`;

          if (
            state === 1 &&
            store.djMixEnabled &&
            !isMixingRef.current &&
            cur >= 3 &&
            dur >= triggerPointSec + 8 &&
            mixTriggeredForTrackRef.current !== trackTriggerKey
          ) {
            const remaining = (dur - cur) / (store.playbackRate || 1);
            const nextInfo = store.peekNextTrack();

            if (nextInfo?.track?.videoId) {
              const standbyIdx = 1 - activeDeckIdxRef.current;
              const standby = decksRef.current[standbyIdx];

              // 1. Nạp trước (cue) bài kế tiếp sớm 10 giây ở trạng thái tắt tiếng
              if (
                remaining <= triggerPointSec + 10 &&
                cuedNextVideoIdRef.current !== nextInfo.track.videoId &&
                deckReadyRef.current[standbyIdx] &&
                standby
              ) {
                cuedNextVideoIdRef.current = nextInfo.track.videoId;
                try {
                  standby.mute?.();
                  standby.setVolume?.(0);
                  standby.cueVideoById?.({
                    videoId: nextInfo.track.videoId,
                    startSeconds: 0,
                    suggestedQuality: 'small',
                  });
                } catch {}
              }

              // 2. Bắt đầu nạp đệm & hòa âm trước 2s so với mốc giao thoa để tiếng vào đúng nhịp không bị hụt
              const armLeadSec = IS_IOS ? 0.2 : 2.0;
              if (remaining <= triggerPointSec + armLeadSec && remaining > 1.0) {
                mixTriggeredForTrackRef.current = trackTriggerKey;
                startDJCrossfade(nextInfo, mixSec, false);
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
      {/* Dual-Deck in-viewport stacked YouTube IFrames (prevents Chrome/Edge offscreen throttling on Deck B!) */}
      <div
        aria-hidden="true"
        className="fixed bottom-0 right-0 w-[200px] h-[112px] pointer-events-none -z-50"
        style={{ opacity: 0.002 }}
      >
        <div id="aurora-yt-deck-a" className="absolute inset-0 w-full h-full" />
        <div id="aurora-yt-deck-b" className="absolute inset-0 w-full h-full" />
      </div>
    </>
  );
}
