import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

/** Как часто спрашивать сервер о новой версии, пока приложение открыто. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * Новая версия скачивается сама, но включается только по кнопке: страница перезагрузится,
 * когда пользователь готов. Повтор о проверке при возвращении в приложение нужен iPhone:
 * приложение с экрана «Домой» может неделями не перезапускаться.
 */
export function UpdateBanner({ hidden }: { hidden: boolean }) {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [later, setLater] = useState(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW: (_url, r) => r && setRegistration(r),
  });

  useEffect(() => {
    if (!registration) return;
    const check = () => {
      if (navigator.onLine && !registration.installing) registration.update().catch(() => {});
    };
    const onVisible = () => document.visibilityState === 'visible' && check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [registration]);

  if (!needRefresh || later || hidden) return null;
  return (
    <div className="update-banner" role="status">
      <span>Доступна новая версия</span>
      <button className="btn btn-sm btn-primary" onClick={() => updateServiceWorker(true)}>
        Обновить
      </button>
      <button className="btn btn-sm btn-ghost update-later" onClick={() => setLater(true)}>
        Позже
      </button>
    </div>
  );
}
