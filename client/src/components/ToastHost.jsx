import React from 'react';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { useToastStore } from '../stores/useToastStore';

export default function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismissToast = useToastStore((s) => s.dismissToast);

  if (!toasts.length) return null;

  return (
    <div className="fixed top-4 right-4 z-[90] flex flex-col gap-2 pointer-events-none max-w-xs sm:max-w-sm">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismissToast(t.id)}
          className={`pointer-events-auto text-left px-3.5 py-2.5 rounded-2xl border text-xs font-medium flex items-center gap-2 shadow-xl ${
            t.type === 'success'
              ? 'bg-[#0F1B17] border-emerald-500/35 text-emerald-200'
              : t.type === 'error'
              ? 'bg-[#201014] border-red-500/35 text-red-200'
              : 'bg-[#12131D] border-white/15 text-[#F4F5F8]'
          }`}
        >
          {t.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          ) : t.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#C4B5FD] flex-shrink-0" />
          )}
          <span className="leading-snug">{t.message}</span>
        </button>
      ))}
    </div>
  );
}
