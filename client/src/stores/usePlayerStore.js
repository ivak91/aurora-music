import { create } from 'zustand';
import { musicProvider } from '../providers/musicProvider';
import { useLibraryStore } from './useLibraryStore';
import { useProgressStore } from './useProgressStore';

let seekHandler = null;

export function registerSeekHandler(fn) {
  seekHandler = fn;
}

const getInitialAfkMode = () => {
  try {
    return localStorage.getItem('aurora_afk_mode') === '1';
  } catch {
    return false;
  }
};

export const usePlayerStore = create((set, get) => ({
  currentTrack: null,
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  isBuffering: false,
  volume: 85,
  isMuted: false,
  shuffle: false,
  repeat: 'off', // 'off' | 'all' | 'one'
  isFullScreen: false,
  fullScreenTab: 'cover', // 'cover' | 'lyrics' | 'queue'
  playerError: null,
  playTrigger: 0,

  // Ultra-Lite AFK Mode (unmounts heavy UI, keeps audio engine running)
  afkMode: getInitialAfkMode(),

  // Sleep Timer for AFK listening ('time' | 'track' | null)
  sleepTimerMode: null,
  sleepTimerEnd: null,

  setAfkMode: (enabled) => {
    const val = Boolean(enabled);
    try {
      localStorage.setItem('aurora_afk_mode', val ? '1' : '0');
    } catch {}
    set((s) => ({
      afkMode: val,
      isFullScreen: val ? false : s.isFullScreen,
    }));
  },

  toggleAfkMode: () => {
    const next = !get().afkMode;
    get().setAfkMode(next);
  },

  setSleepTimer: (value) => {
    if (!value) {
      set({ sleepTimerMode: null, sleepTimerEnd: null });
      return;
    }
    if (value === 'track') {
      set({ sleepTimerMode: 'track', sleepTimerEnd: null });
      return;
    }
    const mins = Number(value);
    if (Number.isFinite(mins) && mins > 0) {
      set({ sleepTimerMode: 'time', sleepTimerEnd: Date.now() + mins * 60 * 1000 });
    }
  },

  clearSleepTimer: () => set({ sleepTimerMode: null, sleepTimerEnd: null }),

  playTrack: (track, list = null, openFullScreen = false) => {
    if (!track) return;
    const queue = list && list.length ? list : [track];
    const index = Math.max(0, queue.findIndex((t) => t.id === track.id));
    useProgressStore.getState().resetProgress();
    useLibraryStore.getState().recordHistory(track);

    set((s) => ({
      currentTrack: track,
      queue,
      currentIndex: index,
      isPlaying: true,
      isBuffering: true,
      playerError: null,
      isFullScreen: s.afkMode ? false : openFullScreen ? true : s.isFullScreen,
      playTrigger: s.playTrigger + 1,
    }));

    // Auto-populate Up Next radio if only 1 track was queued
    if (queue.length === 1 && track.videoId) {
      musicProvider.getUpNext(track.videoId).then((related) => {
        if (related.length > 1 && get().currentTrack?.id === track.id) {
          const rest = related.filter((r) => r.id !== track.id);
          set({ queue: [track, ...rest], currentIndex: 0 });
        }
      });
    }
  },

  playList: (tracks, startIndex = 0, shuffleMode = false) => {
    if (!tracks?.length) return;
    let list = [...tracks];
    if (shuffleMode) {
      list = list.sort(() => Math.random() - 0.5);
    }
    const track = list[startIndex] || list[0];
    set({ shuffle: shuffleMode });
    get().playTrack(track, list, false);
  },

  togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),
  setPlaying: (isPlaying) => set({ isPlaying }),
  setBuffering: (isBuffering) => set({ isBuffering }),
  setPlayerError: (playerError) => set({ playerError }),

  nextTrack: (fromAutoEnd = false) => {
    const { queue, currentIndex, shuffle, repeat, sleepTimerMode } = get();
    if (fromAutoEnd && sleepTimerMode === 'track') {
      set({ isPlaying: false, sleepTimerMode: null, sleepTimerEnd: null });
      return;
    }
    if (!queue.length) return;
    if (repeat === 'one' && fromAutoEnd) {
      get().seekTo(0);
      set({ isPlaying: true });
      return;
    }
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
    useLibraryStore.getState().recordHistory(next);
    set((s) => ({
      currentTrack: next,
      currentIndex: nextIdx,
      isPlaying: true,
      isBuffering: true,
      playerError: null,
      playTrigger: s.playTrigger + 1,
    }));
  },

  prevTrack: () => {
    const { queue, currentIndex } = get();
    const { currentTime } = useProgressStore.getState();
    if (currentTime > 3) {
      get().seekTo(0);
      return;
    }
    if (!queue.length) return;
    const prevIdx = currentIndex > 0 ? currentIndex - 1 : queue.length - 1;
    const prev = queue[prevIdx];
    useProgressStore.getState().resetProgress();
    useLibraryStore.getState().recordHistory(prev);
    set((s) => ({
      currentTrack: prev,
      currentIndex: prevIdx,
      isPlaying: true,
      isBuffering: true,
      playerError: null,
      playTrigger: s.playTrigger + 1,
    }));
  },

  addToQueue: (track) => {
    if (!track) return;
    set((s) => {
      if (!s.currentTrack) {
        return { currentTrack: track, queue: [track], currentIndex: 0, isPlaying: true };
      }
      return { queue: [...s.queue, track] };
    });
  },

  removeFromQueue: (index) => {
    set((s) => {
      const nextQueue = s.queue.filter((_, i) => i !== index);
      let nextIndex = s.currentIndex;
      if (index < s.currentIndex) nextIndex -= 1;
      return { queue: nextQueue, currentIndex: Math.max(0, nextIndex) };
    });
  },

  setVolume: (volume) => set({ volume, isMuted: volume === 0 }),
  toggleMute: () => set((s) => ({ isMuted: !s.isMuted })),
  toggleShuffle: () => set((s) => ({ shuffle: !s.shuffle })),
  cycleRepeat: () =>
    set((s) => ({
      repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off',
    })),

  setFullScreen: (isFullScreen, tab) =>
    set((s) => ({
      isFullScreen: s.afkMode ? false : isFullScreen,
      fullScreenTab: tab || s.fullScreenTab,
    })),

  setFullScreenTab: (fullScreenTab) => set({ fullScreenTab }),

  seekTo: (seconds) => {
    if (seekHandler) seekHandler(seconds);
    useProgressStore.getState().setProgress(seconds, useProgressStore.getState().duration);
  },
}));
