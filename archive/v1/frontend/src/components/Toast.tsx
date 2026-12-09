// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/components/Toast.tsx
// Short messages after an action: "saved", or the database's reason for refusing.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

interface Toast { id: number; kind: 'ok' | 'error'; text: string }
interface ToastApi { ok: (text: string) => void; error: (text: string) => void }
const ToastContext = createContext<ToastApi>({ ok: () => {}, error: () => {} });

let next = 1;
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = next++;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 8000 : 3500);
  }, []);
  const [api] = useState<ToastApi>(() => ({ ok: (t) => push('ok', t), error: (t) => push('error', t) }));
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto rounded-lg border px-4 py-3 text-sm shadow-lg ${
              t.kind === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
            <div className="flex items-start gap-3">
              <span className="flex-1">{t.text}</span>
              <button className="text-current opacity-60 hover:opacity-100" aria-label="Close"
                onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>×</button>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
