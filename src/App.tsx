import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { db } from './data/db';
import { getQueue } from './data/repo';
import { ConceptEditor } from './screens/ConceptEditor';
import { Concepts } from './screens/Concepts';
import { Inbox } from './screens/Inbox';
import { Practice } from './screens/Practice';
import { Progress } from './screens/Progress';
import { Review } from './screens/Review';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';
import { navigate, useRoute } from './ui/router';
import { ToastHost } from './ui/toast';
import { UpdateBanner } from './ui/UpdateBanner';

const NAV: { path: string; label: string; icon: string; match: (p: string) => boolean; desktopOnly?: boolean }[] = [
  { path: '/', label: 'Сегодня', icon: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4', match: (p: string) => p === '/' },
  { path: '/inbox', label: 'Входящие', icon: 'M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5', match: (p: string) => p === '/inbox' },
  { path: '/concepts', label: 'Понятия', icon: 'M5 4h11l3 3v13H5zM9 10h6M9 14h6', match: (p: string) => p.startsWith('/concept') },
  { path: '/practice', label: 'Практика', icon: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM6 11a6 6 0 0012 0M12 17v4', match: (p: string) => p === '/practice' },
  { path: '/progress', label: 'Прогресс', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2', match: (p: string) => p === '/progress' },
  { path: '/settings', label: 'Настройки', icon: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3', match: (p: string) => p === '/settings', desktopOnly: true },
];

export function App() {
  const path = useRoute();
  const counts = useLiveQuery(async () => ({
    drafts: await db.concepts.where('status').equals('draft').count(),
    due: (await getQueue()).items.length,
  }));

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  let screen;
  if (path === '/') screen = <Today />;
  else if (path === '/inbox') screen = <Inbox />;
  else if (path === '/concepts') screen = <Concepts />;
  else if (path.startsWith('/concept/')) screen = <ConceptEditor key={path} id={decodeURIComponent(path.slice(9))} />;
  else if (path === '/review') screen = <Review />;
  else if (path === '/settings') screen = <Settings />;
  else if (path === '/practice') screen = <Practice />;
  else if (path === '/progress') screen = <Progress />;
  else screen = <Today />;

  const focusMode = path === '/review';

  return (
    <div className={`app ${focusMode ? 'focus' : ''}`}>
      {!focusMode && (
        <nav className="nav" aria-label="Основная навигация">
          <span className="brand">Активная речь</span>
          {NAV.map((n) => {
            const badge = n.path === '/inbox' ? counts?.drafts : n.path === '/' ? counts?.due : 0;
            return (
              <button
                key={n.path}
                className={`nav-item ${n.match(path) ? 'active' : ''} ${n.desktopOnly ? 'desktop-only' : ''}`}
                aria-current={n.match(path) ? 'page' : undefined}
                onClick={() => navigate(n.path)}
              >
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
                  <path d={n.icon} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>{n.label}</span>
                {!!badge && <span className="nav-badge">{badge}</span>}
              </button>
            );
          })}
        </nav>
      )}
      <main className="main">{screen}</main>
      {/* Во время повторения плашка закрыла бы кнопки оценок — покажется после сессии. */}
      <UpdateBanner hidden={focusMode} />
      <ToastHost />
    </div>
  );
}
