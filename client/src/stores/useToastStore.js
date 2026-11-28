import { create } from 'zustand';

let nextToastId = 1;

export const useToastStore = create((set) => ({
  toasts: [],
  showToast: (message, type = 'info') => {
    if (!message) return;
    const id = nextToastId++;
    set((s) => ({
      toasts: [...s.toasts.slice(-2), { id, message, type }],
    }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 2600);
  },
  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const showToast = (message, type = 'info') =>
  useToastStore.getState().showToast(message, type);
