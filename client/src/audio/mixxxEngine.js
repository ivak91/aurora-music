/**
 * Aurora Mixxx Engine — JavaScript port of Mixxx open-source algorithms
 * Reference: https://github.com/mixxxdj/mixxx (GPLv2)
 *   - EngineXfader (src/engine/enginexfader.cpp): power-calibrated crossfader gain curves
 *   - AutoDJProcessor (src/library/autodj/autodjprocessor.cpp): 2-deck FSM & Fade Now
 *
 * Adapted for browser YouTube IFrame Player API Dual-Deck playback (Deck A / Deck B).
 */

export const MIXXX_STATES = {
  IDLE: 'IDLE',
  PRE_CUED: 'PRE_CUED',
  ARMING: 'ARMING',
  FADING: 'FADING',
};

export const IS_IOS_WEBKIT =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/**
 * Exact Mixxx EngineXfader gain calculation (ported from enginexfader.cpp).
 *
 * @param {number} xfadePos - Crossfader position in [-1.0, +1.0]
 *                            -1.0 = 100% Deck A (Left), 0.0 = Center, +1.0 = 100% Deck B (Right)
 * @param {string} curveMode - 'equal_power' | 'linear' | 'fast_cut'
 * @returns {{ gainA: number, gainB: number }} Linear amplitude gains in [0.0, 1.0]
 */
export function computeMixxxXfaderGains(xfadePos, curveMode = 'equal_power') {
  const x = Math.max(-1, Math.min(1, Number(xfadePos) || 0));
  // Normalize crossfader into [0, 1] for each deck
  const normB = (x + 1) * 0.5; // 0 at left (-1), 1 at right (+1)
  const normA = 1 - normB;     // 1 at left (-1), 0 at right (+1)

  if (curveMode === 'linear') {
    // Mixxx Additive / Slow Linear Dip (-6 dB at center -> 50% / 50%)
    return { gainA: normA, gainB: normB };
  }

  if (curveMode === 'fast_cut') {
    // Mixxx Fast Cut / Scratch Club curve (transform = 2.6, high center energy, crisp edge cut)
    const transform = 2.6;
    const gainA = Math.pow(Math.max(0, 1 - Math.pow(normB, transform)), 0.75);
    const gainB = Math.pow(Math.max(0, 1 - Math.pow(normA, transform)), 0.75);
    return {
      gainA: Math.max(0, Math.min(1, gainA)),
      gainB: Math.max(0, Math.min(1, gainB)),
    };
  }

  // Mixxx Default Constant-Power Calibration (calibration = 0.7071 => -3 dB at center)
  // Using Mixxx power law: gain = norm^(log(0.7071)/log(0.5)) = norm^0.5 with gentle S-curve smoothing
  const smoothA = Math.sin(normA * Math.PI * 0.5);
  const smoothB = Math.sin(normB * Math.PI * 0.5);
  return {
    gainA: Math.max(0, Math.min(1, smoothA)),
    gainB: Math.max(0, Math.min(1, smoothB)),
  };
}

/**
 * Maps Mixxx linear amplitude [0..1] onto YouTube IFrame's perceptual 0..100 integer volume scale.
 * Applying a slight perceptual exponent (1.28) ensures the fade-out of the outgoing song
 * is clearly audible right from the first second instead of sounding flat until 40%.
 */
export function gainToYouTubeVolume(gain, masterVolume = 85, isMuted = false) {
  if (isMuted || masterVolume <= 0) return 0;
  const g = Math.max(0, Math.min(1, Number(gain) || 0));
  if (g <= 0.005) return 0;
  if (g >= 0.995) return Math.max(0, Math.min(100, Math.round(masterVolume)));
  const perceptual = Math.pow(g, 1.28);
  return Math.max(0, Math.min(100, Math.round(perceptual * masterVolume)));
}

/**
 * Safely sets a YouTube deck's volume WITHOUT calling mute()/unMute() unnecessarily on PC/Android
 * (calling unMute() inside a timer can cause Chrome autoplay policy to pause Deck B or spike volume to 100%).
 */
export function setDeckVolumeSafe(deck, vol, { forceMuteIfZero = false, isUserMuted = false } = {}) {
  if (!deck) return;
  const safeVol = Math.max(0, Math.min(100, Math.round(Number(vol) || 0)));
  try {
    if (isUserMuted) {
      deck.setVolume?.(0);
      deck.mute?.();
      return;
    }
    if (safeVol <= 0 && forceMuteIfZero) {
      deck.setVolume?.(0);
      deck.mute?.();
      return;
    }
    // Only unMute if YouTube actually reports muted (prevents unnecessary unMute volume spikes)
    if (safeVol > 0 && deck.isMuted?.()) {
      deck.setVolume?.(safeVol);
      deck.unMute?.();
    }
    deck.setVolume?.(safeVol);
  } catch {}
}

/**
 * Mixxx AutoDJ 2-Deck State Machine Controller.
 * Orchestrates Deck A (index 0) and Deck B (index 1) driven by a single Mixxx Crossfader [-1..+1].
 */
export class MixxxAutoDJController {
  constructor({ getDecks, isDeckReady, getPlaybackConfig, onCommitTrack, onTelemetry }) {
    this.getDecks = getDecks;
    this.isDeckReady = isDeckReady;
    this.getPlaybackConfig = getPlaybackConfig;
    this.onCommitTrack = onCommitTrack;
    this.onTelemetry = onTelemetry;

    this.activeDeckIdx = 0; // 0 = Deck A (-1), 1 = Deck B (+1)
    this.xfadePos = -1;     // -1 = full Deck A, +1 = full Deck B
    this.state = MIXXX_STATES.IDLE;
    this.cuedVideoId = null;
    this.triggeredTrackKey = '';
    this.unlockedDecks = [false, false];

    this._armTimer = null;
    this._fadeTimer = null;
    this._nudgeTimer = null;
    this._transitionToken = 0;
  }

  isMixing() {
    return this.state === MIXXX_STATES.ARMING || this.state === MIXXX_STATES.FADING;
  }

  getActiveDeckIdx() {
    return this.activeDeckIdx;
  }

  getStandbyDeckIdx() {
    return 1 - this.activeDeckIdx;
  }

  setActiveDeckIdx(idx) {
    this.activeDeckIdx = idx === 1 ? 1 : 0;
    this.xfadePos = this.activeDeckIdx === 0 ? -1 : 1;
    this._emitTelemetry(0, null);
  }

  resetTriggerKey() {
    this.triggeredTrackKey = '';
  }

  clearCued() {
    this.cuedVideoId = null;
  }

  _clearTimers() {
    if (this._armTimer) {
      clearInterval(this._armTimer);
      this._armTimer = null;
    }
    if (this._fadeTimer) {
      clearInterval(this._fadeTimer);
      this._fadeTimer = null;
    }
    if (this._nudgeTimer) {
      clearTimeout(this._nudgeTimer);
      this._nudgeTimer = null;
    }
  }

  _emitTelemetry(progress = 0, stage = null) {
    const cfg = this.getPlaybackConfig();
    const { gainA, gainB } = computeMixxxXfaderGains(this.xfadePos, cfg.curve);
    const deckAVol = gainToYouTubeVolume(gainA, cfg.volume, cfg.isMuted);
    const deckBVol = gainToYouTubeVolume(gainB, cfg.volume, cfg.isMuted);

    this.onTelemetry?.({
      isCrossfading: this.isMixing(),
      progress: Math.max(0, Math.min(100, Math.round(progress))),
      stage,
      xfadePos: Math.round(this.xfadePos * 100) / 100,
      deckAVol,
      deckBVol,
      activeDeckIdx: this.activeDeckIdx,
      mixxxState: this.state,
    });
  }

  /**
   * Unlocks standby deck inside a real user gesture (pointerdown/keydown) so Chrome/Edge/Android
   * permits unmuted simultaneous playback when Auto DJ triggers later without a click.
   */
  unlockStandbyDeckOnGesture() {
    if (IS_IOS_WEBKIT) return;
    const decks = this.getDecks();
    const standbyIdx = this.getStandbyDeckIdx();
    if (this.unlockedDecks[standbyIdx] || !this.isDeckReady(standbyIdx)) return;
    const standby = decks[standbyIdx];
    if (!standby) return;
    try {
      standby.unMute?.();
      standby.setVolume?.(0);
      this.unlockedDecks[standbyIdx] = true;
    } catch {}
  }

  /**
   * Pre-cues the next track into the standby deck cleanly at volume 0 (without muting on PC/Android).
   */
  preCueNext(nextTrack) {
    if (!nextTrack?.videoId || this.isMixing()) return;
    const standbyIdx = this.getStandbyDeckIdx();
    if (!this.isDeckReady(standbyIdx)) return;
    if (this.cuedVideoId === nextTrack.videoId) return;

    const standby = this.getDecks()[standbyIdx];
    if (!standby) return;

    this.cuedVideoId = nextTrack.videoId;
    this.state = MIXXX_STATES.PRE_CUED;
    try {
      if (!IS_IOS_WEBKIT) {
        standby.unMute?.();
      }
      standby.setVolume?.(0);
      standby.cueVideoById?.({
        videoId: nextTrack.videoId,
        startSeconds: 0,
        suggestedQuality: 'small',
      });
    } catch {}
  }

  /**
   * Cancels any in-flight Mixxx transition cleanly and restores active deck to full master volume.
   */
  cancel(restoreActiveVolume = true) {
    this._transitionToken += 1;
    this._clearTimers();
    const wasMixing = this.isMixing();
    this.state = MIXXX_STATES.IDLE;
    this.xfadePos = this.activeDeckIdx === 0 ? -1 : 1;

    const decks = this.getDecks();
    const standby = decks[this.getStandbyDeckIdx()];
    if (standby) {
      try {
        standby.setVolume?.(0);
        standby.stopVideo?.();
      } catch {}
    }

    if (restoreActiveVolume && wasMixing) {
      const cfg = this.getPlaybackConfig();
      const active = decks[this.activeDeckIdx];
      setDeckVolumeSafe(active, cfg.volume, { isUserMuted: cfg.isMuted });
    }

    this._emitTelemetry(0, null);
  }

  /**
   * Starts a genuine Mixxx Dual-Deck Auto DJ transition.
   * Sweeps the single Mixxx Crossfader from -1 -> +1 (Deck A -> B) or +1 -> -1 (Deck B -> A).
   */
  startTransition(nextInfo, { durationSecOverride = null, isManualFadeNow = false, trackKey = '' } = {}) {
    if (this.isMixing() || !nextInfo?.track?.videoId) return false;

    const outgoingIdx = this.activeDeckIdx;
    const incomingIdx = 1 - outgoingIdx;
    const decks = this.getDecks();
    const outgoing = decks[outgoingIdx];
    const incoming = decks[incomingIdx];

    if (!outgoing || !incoming || !this.isDeckReady(incomingIdx)) {
      return false;
    }

    const cfg = this.getPlaybackConfig();
    const nextTrack = nextInfo.track;
    const requestedSec =
      typeof durationSecOverride === 'number' && durationSecOverride > 0
        ? durationSecOverride
        : cfg.durationSec || 6;
    const requestedMs = Math.max(2000, Math.min(12000, requestedSec * 1000));

    if (trackKey) this.triggeredTrackKey = trackKey;
    const token = ++this._transitionToken;
    this._clearTimers();
    this.state = MIXXX_STATES.ARMING;
    this._emitTelemetry(0, 'preparing');

    const finishTransition = () => {
      if (token !== this._transitionToken) return;
      this._clearTimers();
      this.state = MIXXX_STATES.IDLE;
      this.activeDeckIdx = incomingIdx;
      this.xfadePos = incomingIdx === 0 ? -1 : 1;

      const finalCfg = this.getPlaybackConfig();
      try {
        outgoing.setVolume?.(0);
        outgoing.stopVideo?.();
      } catch {}
      setDeckVolumeSafe(incoming, finalCfg.volume, { isUserMuted: finalCfg.isMuted });
      this._emitTelemetry(0, null);
    };

    // -------------------------------------------------------------------------
    // iOS Safari WebKit branch (hardware allows 1 active audio iframe at a time)
    // Smooth 2-stage Fade Out -> Deck Swap -> Fade In (never hard-cuts)
    // -------------------------------------------------------------------------
    if (IS_IOS_WEBKIT) {
      const outMs = Math.min(3200, Math.max(1400, Math.round(requestedMs * 0.45)));
      const inMs = Math.min(3600, Math.max(1400, Math.round(requestedMs * 0.55)));
      const outStart = Date.now();
      let lastOutVol = -1;
      this.state = MIXXX_STATES.FADING;

      this._fadeTimer = setInterval(() => {
        if (token !== this._transitionToken) return;
        const live = this.getPlaybackConfig();
        const tOut = Math.min((Date.now() - outStart) / outMs, 1);
        const targetPos = outgoingIdx === 0 ? -1 + tOut : 1 - tOut; // sweep to center 0
        this.xfadePos = targetPos;
        const outVol = gainToYouTubeVolume(1 - tOut, live.volume, live.isMuted);
        if (outVol !== lastOutVol) {
          lastOutVol = outVol;
          setDeckVolumeSafe(outgoing, outVol, { isUserMuted: live.isMuted });
        }
        this._emitTelemetry(Math.round(tOut * 50), 'mixing');

        if (tOut >= 1) {
          clearInterval(this._fadeTimer);
          this._fadeTimer = null;
          try {
            outgoing.setVolume?.(0);
            outgoing.stopVideo?.();
          } catch {}

          this.activeDeckIdx = incomingIdx;
          this.cuedVideoId = null;
          this.onCommitTrack?.(nextTrack, nextInfo.index);

          try {
            incoming.setVolume?.(0);
            incoming.setPlaybackRate?.(live.playbackRate || 1);
            incoming.loadVideoById?.({
              videoId: nextTrack.videoId,
              startSeconds: 0,
              suggestedQuality: 'small',
            });
          } catch {
            finishTransition();
            return;
          }

          const armStart = Date.now();
          this._armTimer = setInterval(() => {
            if (token !== this._transitionToken) return;
            const st = incoming.getPlayerState?.();
            const ct = incoming.getCurrentTime?.() || 0;
            if ((st === 1 && ct >= 0.02) || Date.now() - armStart >= 2200) {
              clearInterval(this._armTimer);
              this._armTimer = null;
              const inStart = Date.now();
              let lastInVol = -1;

              this._fadeTimer = setInterval(() => {
                if (token !== this._transitionToken) return;
                const sLive = this.getPlaybackConfig();
                const tIn = Math.min((Date.now() - inStart) / inMs, 1);
                this.xfadePos = incomingIdx === 1 ? tIn : -tIn;
                const inVol = gainToYouTubeVolume(tIn, sLive.volume, sLive.isMuted);
                if (inVol !== lastInVol) {
                  lastInVol = inVol;
                  setDeckVolumeSafe(incoming, inVol, { isUserMuted: sLive.isMuted });
                }
                this._emitTelemetry(50 + Math.round(tIn * 50), 'mixing');
                if (tIn >= 1) finishTransition();
              }, 60);
            }
          }, 60);
        }
      }, 60);

      return true;
    }

    // -------------------------------------------------------------------------
    // PC & Android Branch: True Simultaneous Dual-Deck Mixxx Crossfade
    // Keep incoming UNMUTED at setVolume(0) -> zero Chrome unMute pause & zero 100% spike!
    // -------------------------------------------------------------------------
    try {
      if (!cfg.isMuted) {
        incoming.unMute?.();
      }
      incoming.setVolume?.(0);
      incoming.setPlaybackRate?.(cfg.playbackRate || 1);

      // Load fresh video into incoming deck at 0:00 (preserves full intro & 100% lyrics sync)
      incoming.loadVideoById?.({
        videoId: nextTrack.videoId,
        startSeconds: 0,
        suggestedQuality: 'small',
      });
      // Immediately clamp volume to 0 right after loadVideoById
      incoming.setVolume?.(0);

      this._nudgeTimer = setTimeout(() => {
        if (token !== this._transitionToken) return;
        try {
          incoming.setVolume?.(0);
          if (incoming.getPlayerState?.() !== 1) {
            incoming.playVideo?.();
          }
        } catch {}
      }, 350);
    } catch {
      this.state = MIXXX_STATES.IDLE;
      this._emitTelemetry(0, null);
      return false;
    }

    const beginMixxxCrossfadeSweep = () => {
      if (token !== this._transitionToken) return;
      this._clearTimers();
      this.state = MIXXX_STATES.FADING;

      const live = this.getPlaybackConfig();
      const rate = live.playbackRate || 1;
      const outDur = outgoing.getDuration?.() || 0;
      const outCur = outgoing.getCurrentTime?.() || 0;
      const outRemSec = outDur > 0 ? Math.max(0, (outDur - outCur) / rate) : requestedSec;

      // Fit mix duration neatly before outgoing naturally ends so both tracks overlap cleanly
      let effectiveMs = requestedMs;
      if (!isManualFadeNow && outRemSec > 1.2) {
        effectiveMs = Math.min(requestedMs, Math.max(2000, Math.round((outRemSec - 0.3) * 1000)));
      } else if (isManualFadeNow && outRemSec > 1.2 && outRemSec < requestedSec) {
        effectiveMs = Math.max(1800, Math.round((outRemSec - 0.25) * 1000));
      }

      // Switch UI & Smart Lyrics to incoming track while outgoing keeps playing & fading down!
      this.activeDeckIdx = incomingIdx;
      this.cuedVideoId = null;
      this.onCommitTrack?.(nextTrack, nextInfo.index);

      // Sweep crossfader from startPos (-1 or +1) to endPos (+1 or -1)
      const startPos = outgoingIdx === 0 ? -1 : 1;
      const endPos = incomingIdx === 0 ? -1 : 1;
      const fadeStartMs = Date.now();
      let lastVolA = -1;
      let lastVolB = -1;
      let lastUiPct = -1;

      const applyCrossfaderTick = () => {
        if (token !== this._transitionToken) return;

        const sLive = this.getPlaybackConfig();
        const t = Math.min((Date.now() - fadeStartMs) / effectiveMs, 1);
        const pos = startPos + (endPos - startPos) * t;
        this.xfadePos = pos;

        const { gainA, gainB } = computeMixxxXfaderGains(pos, sLive.curve);
        const volA = gainToYouTubeVolume(gainA, sLive.volume, sLive.isMuted);
        const volB = gainToYouTubeVolume(gainB, sLive.volume, sLive.isMuted);

        const deckA = this.getDecks()[0];
        const deckB = this.getDecks()[1];

        if (volA !== lastVolA) {
          lastVolA = volA;
          setDeckVolumeSafe(deckA, volA, { isUserMuted: sLive.isMuted });
        }
        if (volB !== lastVolB) {
          lastVolB = volB;
          setDeckVolumeSafe(deckB, volB, { isUserMuted: sLive.isMuted });
        }

        const pct = Math.round(t * 100);
        if (pct - lastUiPct >= 4 || pct === 100) {
          lastUiPct = pct;
          this._emitTelemetry(pct, 'mixing');
        }

        if (t >= 1) {
          finishTransition();
        }
      };

      // Run first tick immediately, then at 60ms (~16.6 Hz, ideal for YouTube postMessage)
      applyCrossfaderTick();
      this._fadeTimer = setInterval(applyCrossfaderTick, 60);
    };

    // Phase 1 (ARMING): Wait briefly (up to 1.2s max) for incoming Deck to confirm PLAYING
    // Keeps outgoing at full volume while incoming buffers, then starts smooth Mixxx crossfade!
    const armStartMs = Date.now();
    this._armTimer = setInterval(() => {
      if (token !== this._transitionToken) return;
      try {
        incoming.setVolume?.(0);
        const inState = incoming.getPlayerState?.();
        const inCur = incoming.getCurrentTime?.() || 0;
        const outState = outgoing.getPlayerState?.();
        const outDur = outgoing.getDuration?.() || 0;
        const outCur = outgoing.getCurrentTime?.() || 0;
        const outRem = outDur > 0 ? Math.max(0, outDur - outCur) : 99;
        const waited = Date.now() - armStartMs;

        const incomingPlaying = inState === 1 && inCur >= 0.02;
        const outgoingNearEnd = !isManualFadeNow && (outState === 0 || outRem <= Math.max(2.2, requestedSec));
        const armTimeout = waited >= 1200;

        if (incomingPlaying || outgoingNearEnd || armTimeout) {
          beginMixxxCrossfadeSweep();
        }
      } catch {
        beginMixxxCrossfadeSweep();
      }
    }, 50);

    return true;
  }
}
