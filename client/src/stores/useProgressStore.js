import { create } from 'zustand';

export const useProgressStore = create((set) => ({
  currentTime: 0,
  duration: 0,
  updatedAt: 0,
  setProgress: (currentTime, duration) =>
    set((state) => ({
      currentTime: Number.isFinite(currentTime) ? currentTime : state.currentTime,
      duration: Number.isFinite(duration) && duration > 0 ? duration : state.duration,
      updatedAt: performance.now(),
    })),
  resetProgress: () => set({ currentTime: 0, duration: 0, updatedAt: performance.now() }),
}));
