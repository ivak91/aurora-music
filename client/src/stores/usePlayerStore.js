import { create } from 'zustand';
import { useProgressStore } from './useProgressStore';
import { useLibraryStore } from './useLibraryStore';
import { showToast } from './useToastStore';

const SESSION_KEY = 'aurora_player_session_v4';
const DJ_MIX_PREFS_KEY = 'aurora_dj_mix_prefs_v2';
const LEGACY_DJ_PREFS_KEY = 'aurora_dj_mix_prefs_v1';
const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];

export const AUTO_DJ_MODES = {
  smooth: {
    id: 'smooth',
    label: 'Fade At Outro (Mixxx)',
    shortLabel: 'Chuẩn',
    desc: 'Chuẩn Mixxx AutoDJ: hòa âm 6s theo đường cong Constant-Power (-3dB), bỏ 2s lặng cuối.',
    enabled: true,
    duration: 6,
    curve: 'equal_power',
    outroTrim: 2,
  },
  lounge: {
    id: 'lounge',
    label: 'Full Intro + Outro',
    shortLabel: 'Lounge',
    desc: 'Giao thoa dài êm ái 9s kiểu Mixxx Lounge, cực mượt cho Ballad, Chill & Acoustic.',
    enabled: true,
    duration: 9,
    curve: 'equal_power',
    outroTrim: 1,
  },
  club: {
    id: 'club',
    label: 'Club Fast Cut (Mixxx)',
    shortLabel: 'Club',
    desc: 'Đường cong Fast Cut 3s (Transform 2.6) đẩy bài mới dứt khoát cho Remix & Vinahouse.',
    enabled: true,
    duration: 3,
    curve: 'fast_cut',
    outroTrim: 3,
  },
  off: {
    id: 'off',
    label: 'Tắt (Trọn bài)',
    shortLabel: 'Tắt',
    desc: 'Phát trọn vẹn 100% từng bài hát, không chồng tiếng hay cắt đoạn cuối.',
    enabled: false,
    duration: 0,
    curve: 'equal_power',
    outroTrim: 0,
  },
};

export const CROSSFADER_CURVES = {
  equal_power: {
    id: 'equal_power',
    label: 'Constant Power',
    desc: 'Mixxx -3dB • êm ái giữ năng lượng',
  },
  linear: {
    id: 'linear',
    label: 'Linear Dip',
    desc: 'Mixxx -6dB • giảm đều rõ rệt ở giữa',
  },
  fast_cut: {
    id: 'fast_cut',
    label: 'Fast Cut',
    desc: 'Mixxx Club • cắt gọn, giữ lực trống',
  },
};

const CYCLE_MODE_ORDER = ['smooth', 'lounge', 'club', 'off'];

let registeredSeekHandler = null;
export function registerSeekHandler(fn) {
  registeredSeekHandler = typeof fn === 'function' ? fn : null;
}

let registeredFadeNowHandler = null;
export function registerFadeNowHandler(fn) {
  registeredFadeNowHandler = typeof fn === 'function' ? fn : null;
}

let registeredReloadHandler = null;
export function registerReloadHandler(fn) {
  registeredReloadHandler = typeof fn === 'function' ? fn : null;
}

const loadJson = (key) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

export function persistPlayerSession(state, currentTimeOverride = null) {
  try {
    if (!state?.currentTrack) return;
    const time =
      typeof currentTimeOverride === 'number' && Number.isFinite(currentTimeOverride)
        ? currentTimeOverride
        : useProgressStore.getState().currentTime || 0;

    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        currentTrack: state.currentTrack,
        queue: Array.isArray(state.queue) ? state.queue.slice(0, 120) : [],
        originalQueue: Array.isArray(state.originalQueue) ? state.originalQueue.slice(0, 120) : [],
        currentIndex: state.currentIndex ?? 0,
        volume: state.volume ?? 85,
        isMuted: Boolean(state.isMuted),
        shuffle: Boolean(state.shuffle),
        repeat: state.repeat || 'off',
        playbackRate: state.playbackRate || 1,
        resumeTime: Math.max(0, Math.floor(time)),
        savedAt: Date.now(),
      })
    );
  } catch {}
}

const saveDjMixPrefs = ({ djMixMode, djMixEnabled, djMixDuration, djMixCurve, djOutroTrim }) => {
  try {
    localStorage.setItem(
      DJ_MIX_PREFS_KEY,
      JSON.stringify({
        djMixMode: djMixMode || 'smooth',
        djMixEnabled: Boolean(djMixEnabled),
        djMixDuration: Math.max(2, Math.min(12, Number(djMixDuration) || 6)),
        djMixCurve: CROSSFADER_CURVES[djMixCurve] ? djMixCurve : 'equal_power',
        djOutroTrim: Math.max(0, Math.min(10, Number(djOutroTrim) || 0)),
      })
    );
  } catch {}
};

function fisherYatesShuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getTrackKey(track) {
  return track?.videoId || track?.id || '';
}

const savedSession = loadJson(SESSION_KEY);
const savedDjPrefs = loadJson(DJ_MIX_PREFS_KEY) || loadJson(LEGACY_DJ_PREFS_KEY);

const initialDjEnabled = savedDjPrefs?.djMixEnabled !== false;
const initialDjMode =
  savedDjPrefs?.djMixMode && (AUTO_DJ_MODES[savedDjPrefs.djMixMode] || savedDjPrefs.djMixMode === 'custom')
    ? savedDjPrefs.djMixMode
    : initialDjEnabled
    ? 'smooth'
    : 'off';
const initialDjDuration =
  typeof savedDjPrefs?.djMixDuration === 'number'
    ? Math.max(2, Math.min(12, Math.round(savedDjPrefs.djMixDuration)))
    : AUTO_DJ_MODES.smooth.duration;
const initialDjCurve = CROSSFADER_CURVES[savedDjPrefs?.djMixCurve]
  ? savedDjPrefs.djMixCurve
  : AUTO_DJ_MODES.smooth.curve;
const initialDjOutroTrim =
  typeof savedDjPrefs?.djOutroTrim === 'number'
    ? Math.max(0, Math.min(10, Math.round(savedDjPrefs.djOutroTrim)))
    : AUTO_DJ_MODES.smooth.outroTrim;

const initialQueue = Array.isArray(savedSession?.queue) ? savedSession.queue : [];
const initialOriginalQueue =
  Array.isArray(savedSession?.originalQueue) && savedSession.originalQueue.length
    ? savedSession.originalQueue
    : initialQueue;

export const usePlayerStore = create((set, get) => ({
  currentTrack: savedSession?.currentTrack || null,
  queue: initialQueue,
  originalQueue: initialOriginalQueue,
  currentIndex:
    typeof savedSession?.currentIndex === 'number' && savedSession.currentIndex >= 0
      ? Math.min(savedSession.currentIndex, Math.max(0, initialQueue.length - 1))
      : initialQueue.length
      ? 0
      : -1,
  isPlaying: false,
  isBuffering: false,
  volume: typeof savedSession?.volume === 'number' ? savedSession.volume : 85,
  isMuted: Boolean(savedSession?.isMuted),
  shuffle: Boolean(savedSession?.shuffle),
  repeat: ['off', 'all', 'one'].includes(savedSession?.repeat) ? savedSession.repeat : 'off',
  autoplay: false,
  playbackRate: PLAYBACK_RATES.includes(savedSession?.playbackRate) ? savedSession.playbackRate : 1,
  lyricsOffset: 0,
  afkMode: false,
  sleepTimerMode: null, // null | 'time' | 'track'
  sleepTimerEnd: null,
  sleepTimerPreset: null, // null | 15 | 30 | 60 | 'track' | 'custom' | 'clock'
  sleepTimerLabel: '',
  sleepTimerModalOpen: false,
  sleepTimerTargetTrack: null,
  isFullScreen: false,
  fullScreenTab: 'cover',
  playerError: null,
  playTrigger: 0,
  slideDirection: 'next', // 'next' | 'prev'
  resumeSeekTime: typeof savedSession?.resumeTime === 'number' ? savedSession.resumeTime : 0,
  consecutiveErrors: 0,
  _lastAutoAdvanceAt: 0,

  // Mixxx-inspired Auto DJ (2-Deck YouTube IFrame API direct crossfade — 100% lyrics-safe)
  djMixMode: initialDjMode,
  djMixEnabled: initialDjMode !== 'off' && initialDjEnabled,
  djMixDuration: initialDjDuration,
  djMixCurve: initialDjCurve,
  djOutroTrim: initialDjOutroTrim,
  lastActiveDjMode: initialDjMode !== 'off' ? initialDjMode : 'smooth',
  isCrossfading: false,
  crossfadeProgress: 0,
  crossfadeStage: null, // null | 'preparing' | 'mixing'
  mixxxXfadePos: -1,    // -1.0 (Deck A) -> 0.0 (Center) -> +1.0 (Deck B)
  mixxxDeckAVol: 85,
  mixxxDeckBVol: 0,
  mixxxActiveDeck: 0,   // 0 = Deck A, 1 = Deck B
  mixxxState: 'IDLE',

  setCrossfading: (isCrossfading, progress = 0, stage = null) =>
    set({
      isCrossfading: Boolean(isCrossfading),
      crossfadeProgress: isCrossfading ? Math.max(0, Math.min(100, Math.round(progress))) : 0,
      crossfadeStage: isCrossfading ? stage || 'mixing' : null,
    }),

  setMixxxTelemetry: ({
    isCrossfading,
    progress = 0,
    stage = null,
    xfadePos = -1,
    deckAVol = 0,
    deckBVol = 0,
    activeDeckIdx = 0,
    mixxxState = 'IDLE',
  }) =>
    set({
      isCrossfading: Boolean(isCrossfading),
      crossfadeProgress: isCrossfading ? Math.max(0, Math.min(100, Math.round(progress))) : 0,
      crossfadeStage: isCrossfading ? stage || 'mixing' : null,
      mixxxXfadePos: Number.isFinite(xfadePos) ? xfadePos : -1,
      mixxxDeckAVol: Math.max(0, Math.min(100, Math.round(deckAVol))),
      mixxxDeckBVol: Math.max(0, Math.min(100, Math.round(deckBVol))),
      mixxxActiveDeck: activeDeckIdx === 1 ? 1 : 0,
      mixxxState: mixxxState || 'IDLE',
    }),

  setDjMixMode: (modeId) => {
    const preset = AUTO_DJ_MODES[modeId];
    if (!preset) return;
    const prev = get();
    const nextState =
      modeId === 'off'
        ? {
            djMixMode: 'off',
            djMixEnabled: false,
            djMixDuration: prev.djMixDuration,
            djMixCurve: prev.djMixCurve,
            djOutroTrim: prev.djOutroTrim,
            lastActiveDjMode: prev.djMixMode !== 'off' ? prev.djMixMode : prev.lastActiveDjMode,
          }
        : {
            djMixMode: modeId,
            djMixEnabled: true,
            djMixDuration: preset.duration,
            djMixCurve: preset.curve,
            djOutroTrim: preset.outroTrim,
            lastActiveDjMode: modeId,
          };

    saveDjMixPrefs(nextState);
    set(nextState);
    showToast(
      modeId === 'off'
        ? 'Đã tắt Auto DJ (phát trọn bài)'
        : `Auto DJ: ${preset.label} (${preset.duration}s • Outro -${preset.outroTrim}s)`,
      'success'
    );
  },

  cycleDjMixMode: () => {
    const cur = get().djMixMode;
    const idx = CYCLE_MODE_ORDER.indexOf(cur);
    const nextMode = idx === -1 ? 'smooth' : CYCLE_MODE_ORDER[(idx + 1) % CYCLE_MODE_ORDER.length];
    get().setDjMixMode(nextMode);
  },

  setDjMixEnabled: (enabled) => {
    const next = Boolean(enabled);
    const prev = get();
    if (!next) {
      get().setDjMixMode('off');
      return;
    }
    const targetMode = prev.lastActiveDjMode && prev.lastActiveDjMode !== 'off' ? prev.lastActiveDjMode : 'smooth';
    if (targetMode === 'custom') {
      const nextState = {
        djMixMode: 'custom',
        djMixEnabled: true,
        djMixDuration: prev.djMixDuration,
        djMixCurve: prev.djMixCurve,
        djOutroTrim: prev.djOutroTrim,
      };
      saveDjMixPrefs(nextState);
      set(nextState);
      showToast(`Đã bật Auto DJ Tùy chỉnh (${prev.djMixDuration}s)`, 'success');
    } else {
      get().setDjMixMode(targetMode);
    }
  },

  toggleDjMix: () => {
    get().setDjMixEnabled(!get().djMixEnabled);
  },

  setDjMixDuration: (seconds) => {
    const clamped = Math.max(2, Math.min(12, Math.round(Number(seconds) || 6)));
    const prev = get();
    const nextState = {
      djMixMode: 'custom',
      djMixEnabled: true,
      djMixDuration: clamped,
      djMixCurve: prev.djMixCurve,
      djOutroTrim: prev.djOutroTrim,
      lastActiveDjMode: 'custom',
    };
    saveDjMixPrefs(nextState);
    set(nextState);
  },

  setDjMixCurve: (curveId) => {
    if (!CROSSFADER_CURVES[curveId]) return;
    const prev = get();
    const nextState = {
      djMixMode: 'custom',
      djMixEnabled: true,
      djMixDuration: prev.djMixDuration,
      djMixCurve: curveId,
      djOutroTrim: prev.djOutroTrim,
      lastActiveDjMode: 'custom',
    };
    saveDjMixPrefs(nextState);
    set(nextState);
    showToast(`Đường cong Crossfader: ${CROSSFADER_CURVES[curveId].label}`, 'info');
  },

  setDjOutroTrim: (seconds) => {
    const clamped = Math.max(0, Math.min(10, Math.round(Number(seconds) || 0)));
    const prev = get();
    const nextState = {
      djMixMode: 'custom',
      djMixEnabled: true,
      djMixDuration: prev.djMixDuration,
      djMixCurve: prev.djMixCurve,
      djOutroTrim: clamped,
      lastActiveDjMode: 'custom',
    };
    saveDjMixPrefs(nextState);
    set(nextState);
  },

  /** Mixxx "Fade Now": Hòa âm chuyển bài DJ ngay lập tức sang bài kế tiếp trong hàng đợi */
  fadeToNextTrack: () => {
    const nextInfo = get().peekNextTrack();
    if (!nextInfo?.track) {
      showToast('Không có bài tiếp theo trong hàng đợi để chuyển DJ', 'info');
      return;
    }
    if (registeredFadeNowHandler) {
      const started = registeredFadeNowHandler(nextInfo);
      if (started) {
        showToast(`Đang hòa âm Mixxx sang "${nextInfo.track.title}"...`, 'info');
        return;
      }
    }
    get().nextTrack(false);
  },

  consumeResumeSeekTime: () => {
    const val = get().resumeSeekTime || 0;
    if (val > 0) set({ resumeSeekTime: 0 });
    return val;
  },

  seekTo: (seconds) => {
    const dur = useProgressStore.getState().duration || 0;
    const clamped = Math.max(0, dur > 0 ? Math.min(seconds, dur) : seconds);
    useProgressStore.getState().setProgress(clamped, dur);
    if (registeredSeekHandler) {
      registeredSeekHandler(clamped);
    }
  },

  reloadCurrentTrack: () => {
    const active = get().currentTrack;
    if (!active) return;
    if (registeredReloadHandler) {
      registeredReloadHandler();
      showToast('Đang làm mới luồng phát nhạc...', 'info');
      return;
    }
    set((s) => ({ isPlaying: true, isBuffering: true, playerError: null, playTrigger: s.playTrigger + 1 }));
  },

  playTrack: (track, list = null, openFullScreen = false) => {
    if (!track) return;
    const baseList = Array.isArray(list) && list.length ? [...list] : [track];
    const { shuffle } = get();
    const targetKey = getTrackKey(track);

    let finalQueue = baseList;
    let finalIndex = Math.max(
      0,
      baseList.findIndex((t) => getTrackKey(t) === targetKey)
    );

    if (shuffle && baseList.length > 1) {
      const rest = baseList.filter((_, i) => i !== finalIndex);
      finalQueue = [baseList[finalIndex], ...fisherYatesShuffle(rest)];
      finalIndex = 0;
    }

    useProgressStore.getState().resetProgress();
    set((s) => ({
      currentTrack: finalQueue[finalIndex] || track,
      queue: finalQueue,
      originalQueue: baseList,
      currentIndex: finalIndex,
      isPlaying: true,
      isBuffering: true,
      isCrossfading: false, crossfadeProgress: 0, crossfadeStage: null,
      playerError: null,
      resumeSeekTime: 0,
      slideDirection: 'next',
      consecutiveErrors: 0,
      isFullScreen: openFullScreen ? true : s.isFullScreen,
      playTrigger: s.playTrigger + 1,
    }));

    useLibraryStore.getState().recordHistory(finalQueue[finalIndex] || track);
    persistPlayerSession(get(), 0);
  },

  playList: (tracks, startIndex = 0, shuffleStart = false) => {
    if (!Array.isArray(tracks) || !tracks.length) return;
    const baseList = [...tracks];
    let finalQueue = baseList;
    let finalIndex = Math.max(0, Math.min(startIndex, baseList.length - 1));

    if (shuffleStart) {
      finalQueue = fisherYatesShuffle(baseList);
      finalIndex = 0;
    }

    const firstTrack = finalQueue[finalIndex];
    useProgressStore.getState().resetProgress();
    set((s) => ({
      currentTrack: firstTrack,
      queue: finalQueue,
      originalQueue: baseList,
      currentIndex: finalIndex,
      shuffle: Boolean(shuffleStart),
      isPlaying: true,
      isBuffering: true,
      isCrossfading: false, crossfadeProgress: 0, crossfadeStage: null,
      playerError: null,
      resumeSeekTime: 0,
      slideDirection: 'next',
      consecutiveErrors: 0,
      playTrigger: s.playTrigger + 1,
    }));

    useLibraryStore.getState().recordHistory(firstTrack);
    persistPlayerSession(get(), 0);
  },

  addToQueue: (track) => {
    if (!track) return;
    const { queue, originalQueue, currentTrack } = get();
    if (!currentTrack) {
      get().playTrack(track, [track], false);
      return;
    }
    set({
      queue: [...queue, track],
      originalQueue: [...originalQueue, track],
    });
    showToast(`Đã thêm "${track.title}" vào hàng đợi`, 'success');
  },

  removeFromQueue: (index) => {
    const { queue, currentIndex, originalQueue } = get();
    if (index < 0 || index >= queue.length) return;
    const removed = queue[index];
    const nextQueue = queue.filter((_, i) => i !== index);
    const removedKey = getTrackKey(removed);
    const nextOriginal = originalQueue.filter((t) => getTrackKey(t) !== removedKey);

    if (!nextQueue.length) {
      set({
        queue: [],
        originalQueue: [],
        currentTrack: null,
        currentIndex: -1,
        isPlaying: false,
        isCrossfading: false, crossfadeProgress: 0, crossfadeStage: null,
      });
      return;
    }

    let nextIndex = currentIndex;
    if (index < currentIndex) {
      nextIndex = currentIndex - 1;
    } else if (index === currentIndex) {
      nextIndex = Math.min(currentIndex, nextQueue.length - 1);
      const nextTrack = nextQueue[nextIndex];
      useProgressStore.getState().resetProgress();
      set((s) => ({
        queue: nextQueue,
        originalQueue: nextOriginal.length ? nextOriginal : nextQueue,
        currentIndex: nextIndex,
        currentTrack: nextTrack,
        isCrossfading: false, crossfadeProgress: 0, crossfadeStage: null,
        playTrigger: s.playTrigger + 1,
      }));
      return;
    }

    set({
      queue: nextQueue,
      originalQueue: nextOriginal.length ? nextOriginal : nextQueue,
      currentIndex: nextIndex,
    });
  },

  togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),
  setPlaying: (isPlaying) => set({ isPlaying }),
  setBuffering: (isBuffering) => set({ isBuffering }),
  setPlayerError: (playerError) => set({ playerError }),

  setVolume: (vol) => {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(vol) || 0)));
    set({ volume: clamped, isMuted: clamped === 0 ? true : false });
    persistPlayerSession(get());
  },

  toggleMute: () => {
    set((s) => ({ isMuted: !s.isMuted }));
    persistPlayerSession(get());
  },

  toggleShuffle: () => {
    const { shuffle, queue, originalQueue, currentTrack } = get();
    const nextShuffle = !shuffle;

    if (!queue.length) {
      set({ shuffle: nextShuffle });
      return;
    }

    const base = originalQueue.length ? originalQueue : queue;
    const activeKey = getTrackKey(currentTrack);

    if (nextShuffle) {
      const activeIdxInBase = base.findIndex((t) => getTrackKey(t) === activeKey);
      const activeItem = activeIdxInBase >= 0 ? base[activeIdxInBase] : currentTrack;
      const rest = base.filter((_, idx) => idx !== activeIdxInBase);
      const shuffledQueue = activeItem ? [activeItem, ...fisherYatesShuffle(rest)] : fisherYatesShuffle(base);
      set({
        shuffle: true,
        queue: shuffledQueue,
        originalQueue: base,
        currentIndex: 0,
      });
      showToast('Đã bật Trộn bài (phát hết 100% không lặp)', 'info');
    } else {
      const restoredIndex = Math.max(
        0,
        base.findIndex((t) => getTrackKey(t) === activeKey)
      );
      set({
        shuffle: false,
        queue: [...base],
        currentIndex: restoredIndex,
      });
      showToast('Đã tắt Trộn bài', 'info');
    }
    persistPlayerSession(get());
  },

  cycleRepeat: () => {
    const order = ['off', 'all', 'one'];
    const next = order[(order.indexOf(get().repeat) + 1) % order.length];
    set({ repeat: next });
    const labels = {
      off: 'Lặp lại: Tắt (phát hết playlist rồi dừng)',
      all: 'Lặp lại: Toàn bộ playlist',
      one: 'Lặp lại: 1 bài hiện tại',
    };
    showToast(labels[next], 'info');
    persistPlayerSession(get());
  },

  toggleAutoplay: () => {
    set({ autoplay: false });
  },

  cyclePlaybackRate: () => {
    const cur = get().playbackRate || 1;
    const idx = PLAYBACK_RATES.indexOf(cur);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    set({ playbackRate: next });
    showToast(`Tốc độ phát: ${next}x`, 'info');
    persistPlayerSession(get());
  },

  adjustLyricsOffset: (delta) =>
    set((s) => ({
      lyricsOffset: Math.round((s.lyricsOffset + delta) * 10) / 10,
    })),

  resetLyricsOffset: () => set({ lyricsOffset: 0 }),

  setAfkMode: (enabled) => set({ afkMode: Boolean(enabled) }),
  toggleAfkMode: () => set((s) => ({ afkMode: !s.afkMode })),

  openSleepTimerModal: (track = null) =>
    set({
      sleepTimerModalOpen: true,
      sleepTimerTargetTrack: track || get().currentTrack || null,
    }),

  closeSleepTimerModal: () =>
    set({
      sleepTimerModalOpen: false,
      sleepTimerTargetTrack: null,
    }),

  setSleepTimer: (option) => {
    if (!option) {
      set({
        sleepTimerMode: null,
        sleepTimerEnd: null,
        sleepTimerPreset: null,
        sleepTimerLabel: '',
      });
      showToast('Đã tắt hẹn giờ');
      return;
    }

    if (option === 'track') {
      set({
        sleepTimerMode: 'track',
        sleepTimerEnd: null,
        sleepTimerPreset: 'track',
        sleepTimerLabel: 'Hết bài',
      });
      showToast('Sẽ dừng nhạc sau khi hết bài hiện tại', 'success');
      return;
    }

    // Custom exact clock time: { type: 'clock', time: 'HH:MM' }
    if (typeof option === 'object' && option.type === 'clock' && typeof option.time === 'string') {
      const m = option.time.trim().match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return;
      const hh = Math.max(0, Math.min(23, parseInt(m[1], 10)));
      const mm = Math.max(0, Math.min(59, parseInt(m[2], 10)));
      const now = new Date();
      const target = new Date(now);
      target.setHours(hh, mm, 0, 0);
      if (target.getTime() <= now.getTime() + 15000) {
        target.setDate(target.getDate() + 1);
      }
      const label = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      const diffMins = Math.max(1, Math.round((target.getTime() - now.getTime()) / 60000));
      set({
        sleepTimerMode: 'time',
        sleepTimerEnd: target.getTime(),
        sleepTimerPreset: 'clock',
        sleepTimerLabel: label,
      });
      showToast(`Hẹn giờ tắt lúc ${label} (sau ~${diffMins} phút)`, 'success');
      return;
    }

    // Custom or preset duration in minutes (number or { type: 'minutes', minutes: N })
    const rawMins = typeof option === 'object' ? Number(option.minutes) : Number(option);
    const mins = Math.max(1, Math.min(1440, Math.round(rawMins || 0)));
    if (mins > 0) {
      const isPreset = [15, 30, 60].includes(mins) && typeof option !== 'object';
      const hrs = Math.floor(mins / 60);
      const rem = mins % 60;
      const pretty =
        hrs > 0
          ? rem > 0
            ? `${hrs}g ${rem}p`
            : `${hrs} giờ`
          : `${mins} phút`;
      set({
        sleepTimerMode: 'time',
        sleepTimerEnd: Date.now() + mins * 60000,
        sleepTimerPreset: isPreset ? mins : 'custom',
        sleepTimerLabel: hrs > 0 ? (rem > 0 ? `${hrs}g${rem}p` : `${hrs}g`) : `${mins}p`,
      });
      showToast(`Hẹn giờ tắt nhạc sau ${pretty}`, 'success');
    }
  },

  clearSleepTimer: () =>
    set({
      sleepTimerMode: null,
      sleepTimerEnd: null,
      sleepTimerPreset: null,
      sleepTimerLabel: '',
    }),

  peekNextTrack: () => {
    const { queue, currentIndex, repeat, sleepTimerMode } = get();
    if (!queue.length) return null;
    if (sleepTimerMode === 'track') return null;

    if (repeat === 'one') {
      return { track: queue[currentIndex], index: currentIndex, isWrap: false };
    }
    if (currentIndex + 1 < queue.length) {
      return { track: queue[currentIndex + 1], index: currentIndex + 1, isWrap: false };
    }
    if (repeat === 'all') {
      return { track: queue[0], index: 0, isWrap: true };
    }
    return null;
  },

  commitDJTransition: (nextTrack, nextIndex) => {
    if (!nextTrack) return;
    useProgressStore.getState().resetProgress();
    set({
      currentTrack: nextTrack,
      currentIndex: nextIndex,
      isPlaying: true,
      isBuffering: false,
      playerError: null,
      resumeSeekTime: 0,
      slideDirection: 'next',
      consecutiveErrors: 0,
      _lastAutoAdvanceAt: Date.now(),
    });
    useLibraryStore.getState().recordHistory(nextTrack);
    persistPlayerSession(get(), 0);
  },

  nextTrack: (isAuto = false) => {
    const state = get();
    const { queue, originalQueue, currentIndex, shuffle, repeat, sleepTimerMode, _lastAutoAdvanceAt } = state;
    if (!queue.length) return;

    const now = Date.now();
    if (isAuto && now - _lastAutoAdvanceAt < 1800) {
      return;
    }

    if (isAuto && sleepTimerMode === 'track') {
      set({ isPlaying: false, isCrossfading: false, crossfadeProgress: 0, crossfadeStage: null, sleepTimerMode: null, sleepTimerEnd: null, sleepTimerPreset: null, sleepTimerLabel: '' });
      showToast('Đã dừng nhạc sau khi hết bài theo hẹn giờ');
      return;
    }

    let nextQueue = queue;
    let nextIdx = currentIndex + 1;

    if (isAuto && repeat === 'one') {
      nextIdx = currentIndex;
    } else if (nextIdx >= queue.length) {
      if (repeat === 'all') {
        if (shuffle && originalQueue.length > 1) {
          nextQueue = fisherYatesShuffle(originalQueue);
        }
        nextIdx = 0;
      } else if (!isAuto) {
        nextIdx = 0;
      } else {
        set({ isPlaying: false, isCrossfading: false });
        showToast('Đã phát hết toàn bộ danh sách phát', 'info');
        return;
      }
    }

    const next = nextQueue[nextIdx];
    if (!next) return;

    useProgressStore.getState().resetProgress();
    set((s) => ({
      queue: nextQueue,
      currentTrack: next,
      currentIndex: nextIdx,
      isPlaying: true,
      isBuffering: true,
      isCrossfading: false, crossfadeProgress: 0, crossfadeStage: null,
      playerError: null,
      resumeSeekTime: 0,
      slideDirection: 'next',
      _lastAutoAdvanceAt: isAuto ? now : s._lastAutoAdvanceAt,
      playTrigger: s.playTrigger + 1,
    }));

    useLibraryStore.getState().recordHistory(next);
    persistPlayerSession(get(), 0);
  },

  prevTrack: () => {
    const { queue, currentIndex } = get();
    if (!queue.length) return;

    const curTime = useProgressStore.getState().currentTime || 0;
    if (curTime > 4) {
      get().seekTo(0);
      return;
    }

    const prevIdx = currentIndex > 0 ? currentIndex - 1 : queue.length - 1;
    const prev = queue[prevIdx];
    if (!prev) return;

    useProgressStore.getState().resetProgress();
    set((s) => ({
      currentTrack: prev,
      currentIndex: prevIdx,
      isPlaying: true,
      isBuffering: true,
      isCrossfading: false, crossfadeProgress: 0, crossfadeStage: null,
      playerError: null,
      resumeSeekTime: 0,
      slideDirection: 'prev',
      playTrigger: s.playTrigger + 1,
    }));

    useLibraryStore.getState().recordHistory(prev);
    persistPlayerSession(get(), 0);
  },

  resetConsecutiveErrors: () => {
    if (get().consecutiveErrors !== 0) set({ consecutiveErrors: 0 });
  },

  reportPlaybackError: (message, shouldAutoSkip = true) => {
    const nextErrors = (get().consecutiveErrors || 0) + 1;
    set({ playerError: message, isBuffering: false, isCrossfading: false, crossfadeProgress: 0, crossfadeStage: null, consecutiveErrors: nextErrors });
    if (shouldAutoSkip && get().queue.length > 1 && nextErrors <= 5) {
      setTimeout(() => {
        usePlayerStore.getState().nextTrack(true);
      }, 1200);
    } else if (nextErrors > 5) {
      set({ isPlaying: false });
      showToast('Nhiều bài hát liên tiếp không phát được. Đã tạm dừng.', 'error');
    }
  },

  setFullScreen: (isFullScreen, tab) =>
    set((s) => ({
      isFullScreen,
      fullScreenTab: tab || s.fullScreenTab,
    })),

  setFullScreenTab: (fullScreenTab) => set({ fullScreenTab }),
}));
