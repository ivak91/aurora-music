export const SOUND_MODES = {
  flat: {
    id: 'flat',
    label: 'Cân bằng',
    eq: { low: 0, mid: 0, high: 0 },
    reverbMix: 0,
    reverbDecay: 1.4,
  },
  bass_boost: {
    id: 'bass_boost',
    label: 'Tăng Bass',
    eq: { low: 6.5, mid: -1.0, high: 1.5 },
    reverbMix: 0.08,
    reverbDecay: 1.5,
  },
  vocal_hall: {
    id: 'vocal_hall',
    label: 'Hát / Vang phòng',
    eq: { low: -1.5, mid: 4.0, high: 3.5 },
    reverbMix: 0.28,
    reverbDecay: 2.2,
  },
  acoustic_lounge: {
    id: 'acoustic_lounge',
    label: 'Chill / Không gian',
    eq: { low: 2.5, mid: 1.5, high: 2.0 },
    reverbMix: 0.22,
    reverbDecay: 2.4,
  },
  dj_club: {
    id: 'dj_club',
    label: 'Remix / DJ Club',
    eq: { low: 7.5, mid: 1.0, high: 4.5 },
    reverbMix: 0.16,
    reverbDecay: 1.8,
  },
  night_late: {
    id: 'night_late',
    label: 'Đêm khuya dịu tai',
    eq: { low: 2.0, mid: -0.5, high: -3.5 },
    reverbMix: 0.12,
    reverbDecay: 1.9,
  },
};

export const MIX_MODES = {
  off: {
    id: 'off',
    label: 'Tắt phối',
    desc: 'Phát hết bài rồi chuyển bình thường, không làm mờ đầu/cuối.',
    fadeInSec: 0,
    fadeOutSec: 0,
    crossfadeTriggerSec: 0,
    duckingFactor: 1,
  },
  smooth_fade: {
    id: 'smooth_fade',
    label: 'Chuyển mượt (Apple)',
    desc: 'Làm nhỏ êm 3.5s cuối bài và lớn dần 2.5s đầu bài kế tiếp.',
    fadeInSec: 2.5,
    fadeOutSec: 3.5,
    crossfadeTriggerSec: 0,
    duckingFactor: 0.12,
  },
  dj_blend: {
    id: 'dj_blend',
    label: 'Phối nối DJ (5s)',
    desc: 'Chuyển sớm 5s trước khi hết bài với nhịp phối dứt khoát cho nhạc Remix/EDM.',
    fadeInSec: 1.6,
    fadeOutSec: 4.5,
    crossfadeTriggerSec: 5.0,
    duckingFactor: 0.18,
  },
  lounge_flow: {
    id: 'lounge_flow',
    label: 'Phối êm Lounge (7s)',
    desc: 'Chuyển sớm 7s với dải chuyển dài, mềm mại cho nhạc Chill/Ballad/Lofi.',
    fadeInSec: 4.0,
    fadeOutSec: 6.5,
    crossfadeTriggerSec: 7.0,
    duckingFactor: 0.1,
  },
};

function createImpulseBuffer(ctx, decaySeconds = 2.0, predelaySeconds = 0.025) {
  const sampleRate = ctx.sampleRate;
  const totalSec = Math.max(0.4, decaySeconds + predelaySeconds);
  const length = Math.floor(sampleRate * totalSec);
  const predelaySamples = Math.floor(sampleRate * predelaySeconds);
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = predelaySamples; i < length; i++) {
      const t = (i - predelaySamples) / (length - predelaySamples);
      const env = Math.pow(1 - t, 2.35);
      const jitter = 1 + (ch === 1 ? 0.08 * Math.sin(i * 0.013) : -0.08 * Math.cos(i * 0.011));
      data[i] = (Math.random() * 2 - 1) * env * jitter;
    }
  }
  return impulse;
}

class AuroraSoundEngine {
  constructor() {
    this.ctx = null;
    this.sourceNode = null;
    this.attachedAudioEl = null;
    this.lowShelf = null;
    this.midPeaking = null;
    this.highShelf = null;
    this.convolver = null;
    this.dryGain = null;
    this.wetGain = null;
    this.masterGain = null;
    this.currentDecay = null;
    this.dspActive = false;
  }

  ensureContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  attachAudioElement(audioEl) {
    if (!audioEl || this.attachedAudioEl === audioEl) return this.dspActive;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    try {
      if (!this.sourceNode) {
        this.sourceNode = ctx.createMediaElementSource(audioEl);
      }
      this.attachedAudioEl = audioEl;

      this.lowShelf = ctx.createBiquadFilter();
      this.lowShelf.type = 'lowshelf';
      this.lowShelf.frequency.value = 150;

      this.midPeaking = ctx.createBiquadFilter();
      this.midPeaking.type = 'peaking';
      this.midPeaking.frequency.value = 1100;
      this.midPeaking.Q.value = 1.1;

      this.highShelf = ctx.createBiquadFilter();
      this.highShelf.type = 'highshelf';
      this.highShelf.frequency.value = 4500;

      this.convolver = ctx.createConvolver();
      this.currentDecay = 2.0;
      this.convolver.buffer = createImpulseBuffer(ctx, this.currentDecay);

      this.dryGain = ctx.createGain();
      this.wetGain = ctx.createGain();
      this.masterGain = ctx.createGain();

      this.sourceNode.connect(this.lowShelf);
      this.lowShelf.connect(this.midPeaking);
      this.midPeaking.connect(this.highShelf);

      this.highShelf.connect(this.dryGain);
      this.highShelf.connect(this.convolver);
      this.convolver.connect(this.wetGain);

      this.dryGain.connect(this.masterGain);
      this.wetGain.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);

      this.dspActive = true;
      return true;
    } catch {
      this.dspActive = false;
      return false;
    }
  }

  applySoundSettings({ soundMode = 'flat', customEq = null, reverbAmount = 0.15 }) {
    const preset = SOUND_MODES[soundMode] || SOUND_MODES.flat;
    const eq = customEq || preset.eq;
    const wetLevel = Math.max(0, Math.min(0.65, Number(reverbAmount ?? preset.reverbMix)));
    const dryLevel = Math.max(0.55, 1 - wetLevel * 0.35);

    if (!this.dspActive || !this.ctx) return;

    const now = this.ctx.currentTime;
    try {
      if (this.lowShelf) this.lowShelf.gain.setTargetAtTime(eq.low ?? 0, now, 0.04);
      if (this.midPeaking) this.midPeaking.gain.setTargetAtTime(eq.mid ?? 0, now, 0.04);
      if (this.highShelf) this.highShelf.gain.setTargetAtTime(eq.high ?? 0, now, 0.04);

      if (this.convolver && Math.abs((this.currentDecay || 2) - preset.reverbDecay) > 0.15) {
        this.currentDecay = preset.reverbDecay;
        this.convolver.buffer = createImpulseBuffer(this.ctx, this.currentDecay);
      }

      if (this.dryGain) this.dryGain.gain.setTargetAtTime(dryLevel, now, 0.05);
      if (this.wetGain) this.wetGain.gain.setTargetAtTime(wetLevel, now, 0.05);
    } catch {}
  }

  computeTransitionFactor(currentTime, duration, mixModeId) {
    const mode = MIX_MODES[mixModeId] || MIX_MODES.smooth_fade;
    if (!mode || mode.id === 'off' || !Number.isFinite(duration) || duration <= 12) {
      return 1;
    }

    const minFloor = mode.duckingFactor ?? 0.12;

    if (mode.fadeInSec > 0 && currentTime >= 0 && currentTime < mode.fadeInSec) {
      const ratio = currentTime / mode.fadeInSec;
      const eased = 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, ratio)));
      return minFloor + (1 - minFloor) * eased;
    }

    const remaining = duration - currentTime;
    if (mode.fadeOutSec > 0 && remaining >= 0 && remaining <= mode.fadeOutSec) {
      const ratio = remaining / mode.fadeOutSec;
      const eased = 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, ratio)));
      return minFloor + (1 - minFloor) * eased;
    }

    return 1;
  }
}

export const auroraSoundEngine = new AuroraSoundEngine();
