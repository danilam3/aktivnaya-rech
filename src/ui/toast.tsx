import { useEffect, useState } from 'react';

interface ToastMsg {
  id: number;
  text: string;
  kind: 'info' | 'error';
  action?: { label: string; run: () => void };
}

let listeners: ((t: ToastMsg) => void)[] = [];
let counter = 0;

export function toast(text: string, opts: { kind?: 'info' | 'error'; action?: ToastMsg['action'] } = {}) {
  const msg: ToastMsg = { id: ++counter, text, kind: opts.kind ?? 'info', action: opts.action };
  listeners.forEach((l) => l(msg));
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : 'Неизвестная ошибка.';
}

export function ToastHost() {
  const [items, setItems] = useState<ToastMsg[]>([]);
  useEffect(() => {
    const l = (t: ToastMsg) => {
      setItems((xs) => [...xs, t]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), t.action ? 7000 : 3500);
    };
    listeners.push(l);
    return () => {
      listeners = listeners.filter((x) => x !== l);
    };
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span>{t.text}</span>
          {t.action && (
            <button
              className="toast-action"
              onClick={() => {
                t.action!.run();
                setItems((xs) => xs.filter((x) => x.id !== t.id));
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
