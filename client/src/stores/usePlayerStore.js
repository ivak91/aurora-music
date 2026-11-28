import { create } from 'zustand';
import { useProgressStore } from './useProgressStore';
import { useLibraryStore } from './useLibraryStore';
import { showToast } from './useToastStore';

const SESSION_KEY = 'aurora_player_session_v4';
const DJ_MIX_PREFS_KEY = 'aurora_dj_mix_prefs_v1';
const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];

let registeredSeekHandler = null;
export function registerSeekHandler(fn) {
  registeredSeekHandler = typeof fn === 'function' ? fn : null;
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

const saveDjMixPrefs = (enabled, duration) => {
  try {
    localStorage.setItem(
      DJ_MIX_PREFS_KEY,
      JSON.stringify({
        djMixEnabled: Boolean(enabled),
        djMixDuration: Math.max(2, Math.min(12, Number(duration) || 6)),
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
const savedDjPrefs = loadJson(DJ_MIX_PREFS_KEY);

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
  isFullScreen: false,
  fullScreenTab: 'cover',
  playerError: null,
  playTrigger: 0,
  slideDirection: 'next', // 'next' | 'prev'
  resumeSeekTime: typeof savedSession?.resumeTime === 'number' ? savedSession.resumeTime : 0,
  consecutiveErrors: 0,
  _lastAutoAdvanceAt: 0,

  // Dual-Deck DJ Mix settings (YouTube IFrame API direct volume crossfade)
  djMixEnabled: savedDjPrefs?.djMixEnabled !== false,
  djMixDuration:
    typeof savedDjPrefs?.djMixDuration === 'number'
      ? Math.max(2, Math.min(12, savedDjPrefs.djMixDuration))
      : 6,

  setDjMixEnabled: (enabled) => {
    const next = Boolean(enabled);
    const dur = get().djMixDuration;
    saveDjMixPrefs(next, dur);
    set({ djMixEnabled: next });
    showToast(next ? `Đã bật chuyển bài DJ Mix (${dur}s)` : 'Đã tắt chuyển bài DJ Mix', 'success');
  },

  toggleDjMix: () => {
    get().setDjMixEnabled(!get().djMixEnabled);
  },

  setDjMixDuration: (seconds) => {
    const clamped = Math.max(2, Math.min(12, Math.round(Number(seconds) || 6)));
    saveDjMixPrefs(get().djMixEnabled, clamped);
    set({ djMixDuration: clamped });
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

    // Nếu đang bật Shuffle và phát danh sách nhiều bài: giữ bài vừa chọn ở đầu, Fisher-Yates trộn phần còn lại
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

  /**
   * Trộn bài chuẩn Fisher-Yates: giữ bài đang phát ở vị trí 0, trộn toàn bộ bài còn lại.
   * Phát lần lượt từ 0 -> queue.length - 1 nên đi hết 100% playlist không bao giờ lặp lại 1-2 bài cũ.
   */
  toggleShuffle: () => {
    const { shuffle, queue, originalQueue, currentIndex, currentTrack } = get();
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

  setSleepTimer: (option) => {
    if (!option) {
      set({ sleepTimerMode: null, sleepTimerEnd: null });
      showToast('Đã tắt hẹn giờ');
      return;
    }
    if (option === 'track') {
      set({ sleepTimerMode: 'track', sleepTimerEnd: null });
      showToast('Sẽ dừng nhạc sau khi hết bài này', 'success');
      return;
    }
    const mins = Number(option);
    if (mins > 0) {
      set({ sleepTimerMode: 'time', sleepTimerEnd: Date.now() + mins * 60000 });
      showToast(`Hẹn giờ tắt nhạc sau ${mins} phút`, 'success');
    }
  },

  clearSleepTimer: () => set({ sleepTimerMode: null, sleepTimerEnd: null }),

  /**
   * Xem trước chính xác bài kế tiếp trong hàng đợi để nạp sẵn vào Deck B cho DJ Mix.
   * Không bao giờ dùng Math.random() nên đảm bảo phát hết 100% playlist.
   */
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

  /**
   * Được gọi bởi PlayerEngine khi Deck B đã bắt đầu phát đè thành công trong chế độ DJ Mix.
   * Cập nhật UI, lịch sử và vị trí hàng đợi mà KHÔNG tăng playTrigger để tránh cắt đứt âm thanh Deck B.
   */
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

  /**
   * Chuyển bài tiếp theo (hết bài tự động hoặc bấm Next thủ công).
   * Đã fix triệt để lỗi lặp lại 1-2 bài: đi tuần tự 0 -> queue.length - 1,
   * có khóa chống bắn đúp sự kiện ENDED trong 1.8 giây.
   */
  nextTrack: (isAuto = false) => {
    const state = get();
    const { queue, originalQueue, currentIndex, shuffle, repeat, sleepTimerMode, _lastAutoAdvanceAt } = state;
    if (!queue.length) return;

    const now = Date.now();
    if (isAuto && now - _lastAutoAdvanceAt < 1800) {
      return;
    }

    if (isAuto && sleepTimerMode === 'track') {
      set({ isPlaying: false, sleepTimerMode: null, sleepTimerEnd: null });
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
          // Tạo vòng trộn Fisher-Yates mới cho lượt phát lại toàn bộ playlist
          nextQueue = fisherYatesShuffle(originalQueue);
        }
        nextIdx = 0;
      } else if (!isAuto) {
        // Người dùng bấm nút Next ở bài cuối -> quay lại đầu danh sách cho tiện
        nextIdx = 0;
      } else {
        set({ isPlaying: false });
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

    // Nếu bài đang phát quá 4 giây -> tua về đầu bài trước khi lùi bài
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
    set({ playerError: message, isBuffering: false, consecutiveErrors: nextErrors });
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
