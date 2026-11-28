import { create } from 'zustand';
import { musicProvider } from '../providers/musicProvider';
import { useLibraryStore } from './useLibraryStore';
import { useProgressStore } from './useProgressStore';
import { showToast } from './useToastStore';

const SESSION_KEY = 'aurora_player_session_v1';
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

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

const getInitialAutoMixFade = () => {
  try {
    return localStorage.getItem('aurora_automix_fade') !== '0';
  } catch {
    return true;
  }
};

const loadSavedSession = () => {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
};

export const persistPlayerSession = (state, explicitTime = null) => {
  try {
    const currentTime =
      explicitTime !== null
        ? explicitTime
        : useProgressStore.getState().currentTime || 0;
    const payload = {
      currentTrack: state.currentTrack || null,
      queue: Array.isArray(state.queue) ? state.queue.slice(0, 50) : [],
      currentIndex: typeof state.currentIndex === 'number' ? state.currentIndex : -1,
      volume: state.volume ?? 85,
      shuffle: Boolean(state.shuffle),
      repeat: state.repeat || 'off',
      autoplay: state.autoplay !== false,
      playbackRate: state.playbackRate || 1,
      savedTime: Math.max(0, Math.floor(currentTime)),
      savedAt: Date.now(),
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch {}
};

const initialSession = loadSavedSession();
if (initialSession?.currentTrack && initialSession.savedTime > 0) {
  useProgressStore
    .getState()
    .setProgress(initialSession.savedTime, initialSession.currentTrack.durationSeconds || 0);
}

export const usePlayerStore = create((set, get) => ({
  currentTrack: initialSession?.currentTrack || null,
  queue: Array.isArray(initialSession?.queue) ? initialSession.queue : [],
  currentIndex: typeof initialSession?.currentIndex === 'number' ? initialSession.currentIndex : -1,
  resumeSeekTime: initialSession?.savedTime || 0,
  isPlaying: false, // Always start paused on reload so browser autoplay policy never stalls
  isBuffering: false,
  volume: initialSession?.volume ?? 85,
  isMuted: false,
  shuffle: Boolean(initialSession?.shuffle),
  repeat: initialSession?.repeat || 'off', // 'off' | 'all' | 'one'
  autoplay: initialSession?.autoplay !== false, // Auto-continue with related radio tracks
  autoMixTransition: getInitialAutoMixFade(), // Smooth fade-out/fade-in between mixed tracks
  playbackRate: initialSession?.playbackRate || 1,
  lyricsOffset: 0, // Seconds offset (-5 to +5) for syncing lyrics to MV intros
  isFullScreen: false,
  fullScreenTab: 'cover', // 'cover' | 'lyrics' | 'queue'
  playerError: null,
  playTrigger: 0,
  consecutiveErrors: 0,

  // Ultra-Lite AFK Mode (unmounts heavy UI, keeps audio engine running)
  afkMode: getInitialAfkMode(),

  // Sleep Timer for AFK listening ('time' | 'track' | null)
  sleepTimerMode: null,
  sleepTimerEnd: null,

  consumeResumeSeekTime: () => {
    const t = get().resumeSeekTime || 0;
    if (t > 0) set({ resumeSeekTime: 0 });
    return t;
  },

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
      showToast('Đã tắt hẹn giờ');
      return;
    }
    if (value === 'track') {
      set({ sleepTimerMode: 'track', sleepTimerEnd: null });
      showToast('Sẽ dừng nhạc sau khi hết bài này', 'success');
      return;
    }
    const mins = Number(value);
    if (Number.isFinite(mins) && mins > 0) {
      set({ sleepTimerMode: 'time', sleepTimerEnd: Date.now() + mins * 60 * 1000 });
      showToast(`Hẹn giờ tắt nhạc sau ${mins} phút`, 'success');
    }
  },

  clearSleepTimer: () => set({ sleepTimerMode: null, sleepTimerEnd: null }),

  toggleAutoMixTransition: () => {
    set((s) => {
      const next = !s.autoMixTransition;
      try {
        localStorage.setItem('aurora_automix_fade', next ? '1' : '0');
      } catch {}
      showToast(next ? 'Đã bật Chuyển bài mượt (Auto-Mix Fade)' : 'Đã tắt Chuyển bài mượt');
      return { autoMixTransition: next };
    });
  },

  toggleAutoplay: () => {
    set((s) => {
      const next = !s.autoplay;
      const updated = { ...s, autoplay: next };
      persistPlayerSession(updated);
      showToast(next ? 'Đã bật Tự động phát tiếp (Radio)' : 'Đã tắt Tự động phát tiếp');
      return { autoplay: next };
    });
  },

  setPlaybackRate: (rate) => {
    const safeRate = PLAYBACK_RATES.includes(rate) ? rate : 1;
    set((s) => {
      const updated = { ...s, playbackRate: safeRate };
      persistPlayerSession(updated);
      return { playbackRate: safeRate };
    });
    showToast(`Tốc độ phát: ${safeRate}x`);
  },

  cyclePlaybackRate: () => {
    const current = get().playbackRate || 1;
    const idx = PLAYBACK_RATES.indexOf(current);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    get().setPlaybackRate(next);
  },

  adjustLyricsOffset: (delta) =>
    set((s) => {
      const next = Math.max(-5, Math.min(5, Math.round((s.lyricsOffset + delta) * 10) / 10));
      return { lyricsOffset: next };
    }),

  resetLyricsOffset: () => set({ lyricsOffset: 0 }),

  resetConsecutiveErrors: () => set({ consecutiveErrors: 0 }),

  reportPlaybackError: (msg, autoSkip = false) => {
    const count = get().consecutiveErrors + 1;
    set({ isBuffering: false, playerError: msg, consecutiveErrors: count });
    if (autoSkip && count <= 3 && get().queue.length > 1) {
      setTimeout(() => {
        // Only skip if still on an errored state
        if (get().playerError === msg) {
          get().nextTrack(true);
        }
      }, 1500);
    } else if (autoSkip && count > 3) {
      set({
        isPlaying: false,
        playerError: 'Nhiều bài liên tiếp không thể phát. Đã tạm dừng để tránh treo trình phát.',
      });
    }
  },

  playTrack: (track, list = null, openFullScreen = false) => {
    if (!track) return;
    const queue = list && list.length ? list : [track];
    const index = Math.max(0, queue.findIndex((t) => t.id === track.id));
    useProgressStore.getState().resetProgress();
    useLibraryStore.getState().recordHistory(track);

    set((s) => {
      const nextState = {
        currentTrack: track,
        queue,
        currentIndex: index,
        resumeSeekTime: 0,
        isPlaying: true,
        isBuffering: true,
        playerError: null,
        lyricsOffset: 0,
        consecutiveErrors: 0,
        isFullScreen: s.afkMode ? false : openFullScreen ? true : s.isFullScreen,
        playTrigger: s.playTrigger + 1,
      };
      persistPlayerSession({ ...s, ...nextState }, 0);
      return nextState;
    });

    // Auto-populate Up Next radio if only 1 track was queued
    if (queue.length === 1 && track.videoId) {
      musicProvider.getUpNext(track.videoId).then((related) => {
        if (related.length > 1 && get().currentTrack?.id === track.id) {
          const rest = related.filter((r) => r.id !== track.id);
          const merged = [track, ...rest];
          set({ queue: merged, currentIndex: 0 });
          persistPlayerSession(get());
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

  nextTrack: async (fromAutoEnd = false) => {
    const { queue, currentIndex, shuffle, repeat, sleepTimerMode, autoplay, currentTrack } = get();
    if (fromAutoEnd && sleepTimerMode === 'track') {
      set({ isPlaying: false, sleepTimerMode: null, sleepTimerEnd: null });
      showToast('Đã dừng nhạc theo hẹn giờ hết bài');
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
      let randIdx = Math.floor(Math.random() * queue.length);
      if (randIdx === currentIndex) randIdx = (randIdx + 1) % queue.length;
      nextIdx = randIdx;
    } else if (nextIdx >= queue.length) {
      if (repeat === 'all') {
        nextIdx = 0;
      } else if (autoplay && currentTrack?.videoId) {
        // Endless Autoplay Radio: pull related tracks seamlessly
        const related = await musicProvider.getUpNext(currentTrack.videoId);
        const existingIds = new Set(queue.map((t) => t.id));
        const fresh = related.filter((r) => r.id && !existingIds.has(r.id));
        if (fresh.length > 0) {
          const extendedQueue = [...queue, ...fresh].slice(-80);
          const newIdx = extendedQueue.findIndex((t) => t.id === fresh[0].id);
          const next = extendedQueue[newIdx];
          useProgressStore.getState().resetProgress();
          useLibraryStore.getState().recordHistory(next);
          set((s) => {
            const nextState = {
              currentTrack: next,
              queue: extendedQueue,
              currentIndex: newIdx,
              resumeSeekTime: 0,
              isPlaying: true,
              isBuffering: true,
              playerError: null,
              lyricsOffset: 0,
              playTrigger: s.playTrigger + 1,
            };
            persistPlayerSession({ ...s, ...nextState }, 0);
            return nextState;
          });
          return;
        }
        set({ isPlaying: false });
        return;
      } else {
        set({ isPlaying: false });
        return;
      }
    }

    const next = queue[nextIdx];
    useProgressStore.getState().resetProgress();
    useLibraryStore.getState().recordHistory(next);
    set((s) => {
      const nextState = {
        currentTrack: next,
        currentIndex: nextIdx,
        resumeSeekTime: 0,
        isPlaying: true,
        isBuffering: true,
        playerError: null,
        lyricsOffset: 0,
        playTrigger: s.playTrigger + 1,
      };
      persistPlayerSession({ ...s, ...nextState }, 0);
      return nextState;
    });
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
    set((s) => {
      const nextState = {
        currentTrack: prev,
        currentIndex: prevIdx,
        resumeSeekTime: 0,
        isPlaying: true,
        isBuffering: true,
        playerError: null,
        lyricsOffset: 0,
        playTrigger: s.playTrigger + 1,
      };
      persistPlayerSession({ ...s, ...nextState }, 0);
      return nextState;
    });
  },

  addToQueue: (track) => {
    if (!track) return;
    set((s) => {
      if (!s.currentTrack) {
        const nextState = { currentTrack: track, queue: [track], currentIndex: 0, isPlaying: true };
        persistPlayerSession({ ...s, ...nextState }, 0);
        return nextState;
      }
      const nextQueue = [...s.queue, track];
      persistPlayerSession({ ...s, queue: nextQueue });
      return { queue: nextQueue };
    });
    showToast(`Đã thêm "${track.title}" vào hàng đợi`, 'success');
  },

  removeFromQueue: (index) => {
    set((s) => {
      const nextQueue = s.queue.filter((_, i) => i !== index);
      let nextIndex = s.currentIndex;
      if (index < s.currentIndex) nextIndex -= 1;
      const nextState = { queue: nextQueue, currentIndex: Math.max(0, nextIndex) };
      persistPlayerSession({ ...s, ...nextState });
      return nextState;
    });
  },

  setVolume: (volume) => {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    set((s) => {
      const nextState = { volume: clamped, isMuted: clamped === 0 };
      persistPlayerSession({ ...s, ...nextState });
      return nextState;
    });
  },

  toggleMute: () => set((s) => ({ isMuted: !s.isMuted })),
  toggleShuffle: () =>
    set((s) => {
      const next = !s.shuffle;
      persistPlayerSession({ ...s, shuffle: next });
      return { shuffle: next };
    }),
  cycleRepeat: () =>
    set((s) => {
      const next = s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off';
      persistPlayerSession({ ...s, repeat: next });
      return { repeat: next };
    }),

  setFullScreen: (isFullScreen, tab) =>
    set((s) => ({
      isFullScreen: s.afkMode ? false : isFullScreen,
      fullScreenTab: tab || s.fullScreenTab,
    })),

  setFullScreenTab: (fullScreenTab) => set({ fullScreenTab }),

  seekTo: (seconds) => {
    const dur = useProgressStore.getState().duration || 0;
    const safeSec = Math.max(0, dur > 0 ? Math.min(dur, seconds) : seconds);
    if (seekHandler) seekHandler(safeSec);
    useProgressStore.getState().setProgress(safeSec, dur);
  },
}));
