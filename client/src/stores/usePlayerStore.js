import { create } from 'zustand';
import { useProgressStore } from './useProgressStore';
import { showToast } from './useToastStore';
import { SOUND_MODES, MIX_MODES, auroraSoundEngine } from '../audio/soundEngine';

const SOUND_PREFS_KEY = 'aurora_sound_prefs_v1';

const loadSoundPrefs = () => {
  try {
    const raw = localStorage.getItem(SOUND_PREFS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && typeof p === 'object' ? p : null;
  } catch {
    return null;
  }
};

const saveSoundPrefs = (state) => {
  try {
    localStorage.setItem(
      SOUND_PREFS_KEY,
      JSON.stringify({
        soundMode: state.soundMode || 'flat',
        customEq: state.customEq || { low: 0, mid: 0, high: 0 },
        reverbAmount: state.reverbAmount ?? 0.12,
        mixMode: state.mixMode || 'smooth_fade',
        autoBlendEnabled: state.autoBlendEnabled !== false,
      })
    );
  } catch {}
};

const initialSound = loadSoundPrefs();
const initialSoundMode = SOUND_MODES[initialSound?.soundMode] ? initialSound.soundMode : 'flat';
const initialMixMode = MIX_MODES[initialSound?.mixMode] ? initialSound.mixMode : 'smooth_fade';

export const usePlayerStore = create((set, get) => ({
  currentTrack: null,
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  isBuffering: false,
  volume: 85,
  isMuted: false,
  shuffle: false,
  repeat: 'off',
  isFullScreen: false,
  fullScreenTab: 'cover',
  playerError: null,
  playTrigger: 0,

  soundMode: initialSoundMode,
  customEq: initialSound?.customEq || { ...SOUND_MODES[initialSoundMode].eq },
  reverbAmount:
    typeof initialSound?.reverbAmount === 'number'
      ? initialSound.reverbAmount
      : SOUND_MODES[initialSoundMode].reverbMix,
  mixMode: initialMixMode,
  autoBlendEnabled: initialSound?.autoBlendEnabled !== false,

  setSoundMode: (modeId) => {
    const preset = SOUND_MODES[modeId];
    if (!preset) return;
    auroraSoundEngine.ensureContext();
    const nextEq = { ...preset.eq };
    const nextReverb = preset.reverbMix;
    set((s) => {
      const next = { ...s, soundMode: modeId, customEq: nextEq, reverbAmount: nextReverb };
      saveSoundPrefs(next);
      auroraSoundEngine.applySoundSettings({
        soundMode: modeId,
        customEq: nextEq,
        reverbAmount: nextReverb,
      });
      return { soundMode: modeId, customEq: nextEq, reverbAmount: nextReverb };
    });
    showToast(`Chế độ âm thanh: ${preset.label}`, 'success');
  },

  setCustomEqBand: (band, dbValue) => {
    if (!['low', 'mid', 'high'].includes(band)) return;
    auroraSoundEngine.ensureContext();
    const clamped = Math.max(-10, Math.min(10, Number(dbValue) || 0));
    set((s) => {
      const nextEq = { ...s.customEq, [band]: clamped };
      const next = { ...s, customEq: nextEq };
      saveSoundPrefs(next);
      auroraSoundEngine.applySoundSettings({
        soundMode: s.soundMode,
        customEq: nextEq,
        reverbAmount: s.reverbAmount,
      });
      return { customEq: nextEq };
    });
  },

  setReverbAmount: (amount) => {
    auroraSoundEngine.ensureContext();
    const clamped = Math.max(0, Math.min(0.65, Number(amount) || 0));
    set((s) => {
      const next = { ...s, reverbAmount: clamped };
      saveSoundPrefs(next);
      auroraSoundEngine.applySoundSettings({
        soundMode: s.soundMode,
        customEq: s.customEq,
        reverbAmount: clamped,
      });
      return { reverbAmount: clamped };
    });
  },

  setMixMode: (modeId) => {
    const preset = MIX_MODES[modeId];
    if (!preset) return;
    auroraSoundEngine.ensureContext();
    const enabled = modeId !== 'off';
    set((s) => {
      const next = { ...s, mixMode: modeId, autoBlendEnabled: enabled };
      saveSoundPrefs(next);
      return { mixMode: modeId, autoBlendEnabled: enabled };
    });
    showToast(`Phối chuyển bài: ${preset.label}`, 'success');
  },

  toggleAutoBlend: () => {
    const { mixMode, autoBlendEnabled } = get();
    if (autoBlendEnabled) {
      get().setMixMode('off');
    } else {
      get().setMixMode(mixMode && mixMode !== 'off' ? mixMode : 'smooth_fade');
    }
  },

  playTrack: (track, list = null, openFullScreen = false) => {
    if (!track) return;
    auroraSoundEngine.ensureContext();
    const queue = list && list.length ? list : [track];
    const index = Math.max(0, queue.findIndex((t) => t.id === track.id));
    useProgressStore.getState().resetProgress();
    set((s) => ({
      currentTrack: track,
      queue,
      currentIndex: index,
      isPlaying: true,
      isBuffering: true,
      playerError: null,
      isFullScreen: openFullScreen ? true : s.isFullScreen,
      playTrigger: s.playTrigger + 1,
    }));
  },

  togglePlay: () => {
    auroraSoundEngine.ensureContext();
    set((s) => ({ isPlaying: !s.isPlaying }));
  },

  setPlaying: (isPlaying) => set({ isPlaying }),
  setBuffering: (isBuffering) => set({ isBuffering }),
  setPlayerError: (playerError) => set({ playerError }),

  nextTrack: () => {
    const { queue, currentIndex, shuffle, repeat } = get();
    if (!queue.length) return;
    let nextIdx = currentIndex + 1;
    if (shuffle && queue.length > 1) {
      nextIdx = Math.floor(Math.random() * queue.length);
    } else if (nextIdx >= queue.length) {
      if (repeat === 'all') nextIdx = 0;
      else {
        set({ isPlaying: false });
        return;
      }
    }
    const next = queue[nextIdx];
    useProgressStore.getState().resetProgress();
    set((s) => ({
      currentTrack: next,
      currentIndex: nextIdx,
      isPlaying: true,
      isBuffering: true,
      playerError: null,
      playTrigger: s.playTrigger + 1,
    }));
  },

  setFullScreen: (isFullScreen, tab) =>
    set((s) => ({
      isFullScreen,
      fullScreenTab: tab || s.fullScreenTab,
    })),

  setFullScreenTab: (fullScreenTab) => set({ fullScreenTab }),
}));
