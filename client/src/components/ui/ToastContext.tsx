import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  tone: ToastTone;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      setTimeout(() => {
        dismiss(id);
      }, 2800);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="pointer-events-none fixed left-3 right-3 top-16 z-[70] flex flex-col items-center gap-2 sm:left-auto sm:right-5 sm:top-5 sm:items-end no-print">
        {toasts.map((t) => {
          const styles =
            t.tone === 'success'
              ? 'border-emerald-300/60 bg-emerald-600/88 text-white'
              : t.tone === 'error'
              ? 'border-rose-300/60 bg-rose-600/88 text-white'
              : t.tone === 'warning'
              ? 'border-amber-300/60 bg-amber-500/90 text-white'
              : 'border-white/30 bg-slate-900/85 text-white';

          const Icon =
            t.tone === 'success'
              ? CheckCircle2
              : t.tone === 'error'
              ? XCircle
              : t.tone === 'warning'
              ? AlertTriangle
              : Info;

          return (
            <div
              key={t.id}
              className={`glass-modal-enter pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-xs font-bold shadow-glass-lg backdrop-blur-xl ${styles}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1">{t.message}</span>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="rounded-md p-0.5 opacity-80 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};
