import { useCallback, useEffect, useRef, useState } from 'react';
import { getQueue, getSettings, recordReview, type QueueItem } from '../data/repo';
import { describeDue, pluralDays, today as todayOf } from '../domain/dates';
import { PROMPT_TEXT, pickPrompt } from '../domain/prompts';
import { previewIntervals } from '../domain/scheduler';
import { RATING_LABELS, type AppSettings, type PromptType, type Rating } from '../domain/types';
import { navigate } from '../ui/router';
import { errorText, toast } from '../ui/toast';
import { AutoTextarea } from '../ui/AutoTextarea';

interface SessionItem extends QueueItem {
  prompt: PromptType;
  /** Повтор в конце сессии после «Не вспомнил» — оценка уже сохранена. */
  retry?: boolean;
}

interface Done {
  term: string;
  rating: Rating;
  due: string;
}

const RATINGS: Rating[] = ['again', 'hard', 'good', 'easy'];

export function Review() {
  const [queue, setQueue] = useState<SessionItem[] | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [answer, setAnswer] = useState('');
  const [done, setDone] = useState<Done[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([getQueue(), getSettings()]).then(([q, s]) => {
      setSettings(s);
      setQueue(q.items.map((i) => ({ ...i, prompt: pickPrompt(i.concept, i.attemptCount) })));
    });
  }, []);

  const item = queue?.[0];
  // Скорость извлечения: от показа вопроса до раскрытия материалов.
  const shownAt = useRef(Date.now());
  const responseSec = useRef<number | null>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    shownAt.current = Date.now();
    responseSec.current = null;
  }, [item]);
  const reveal = useCallback(() => {
    responseSec.current = Math.round((Date.now() - shownAt.current) / 100) / 10;
    setRevealed(true);
  }, []);
  const day = settings ? todayOf(new Date(), settings.day_boundary_hour) : '';

  const next = useCallback(() => {
    setQueue((q) => (q ? q.slice(1) : q));
    setRevealed(false);
    setAnswer('');
  }, []);

  const rate = useCallback(
    async (rating: Rating) => {
      if (!item || busy) return;
      setBusy(true);
      try {
        const r = await recordReview(item.concept.id, rating, item.prompt, answer.trim(), item.retry ? null : responseSec.current);
        setDone((d) => [...d, { term: item.concept.term, rating, due: r.state.due_date }]);
        if (r.mastered) toast(`«${item.concept.term}» закреплено`);
        if (rating === 'again') {
          setQueue((q) => (q ? [...q.slice(1), { ...item, retry: true, prompt: 'explain' }] : q));
          setRevealed(false);
          setAnswer('');
        } else {
          next();
        }
      } catch (e) {
        toast(`Оценка не сохранена: ${errorText(e)}`, { kind: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [item, busy, answer, next],
  );

  // Клавиатура на ноутбуке: пробел — показать, 1–4 — оценка.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'TEXTAREA') return;
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        reveal();
      } else if (revealed && item?.retry && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        next();
      } else if (revealed && !item?.retry && ['1', '2', '3', '4'].includes(e.key)) {
        rate(RATINGS[Number(e.key) - 1]);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [revealed, item, rate, next, reveal]);

  if (!queue || !settings) return null;

  if (!item) return <Summary done={done} day={day} />;

  const c = item.concept;
  const preview = previewIntervals(item.state, day, settings.target_retention);
  const remaining = queue.filter((q) => !q.retry).length;

  return (
    <div className="stack review">
      <header className="review-top">
        <button className="link-back" onClick={() => navigate('/')}>
          ← Закончить
        </button>
        <span className="muted small">
          {item.retry ? 'повтор в сессии' : `осталось ${remaining}`}
        </span>
      </header>
      <div className="progress" aria-hidden>
        <div style={{ width: `${(done.length / (done.length + remaining || 1)) * 100}%` }} />
      </div>

      <section className="card prompt-card">
        <p className="eyebrow">{item.retry ? 'Ещё раз' : 'Вспомни без подсказки'}</p>
        <h1 className="term">{c.term}</h1>
        <p className="prompt-text">{PROMPT_TEXT[item.prompt](c.term)}</p>
        {!revealed && (
          <>
            <AutoTextarea
              rows={3}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Можно ответить вслух или мысленно. Записать — по желанию."
              aria-label="Ваш ответ"
            />
            <button className="btn btn-primary btn-lg" onClick={reveal}>
              Показать материалы для сверки
            </button>
            <p className="muted small hide-mobile">Пробел — показать, затем 1–4 — оценка</p>
          </>
        )}
      </section>

      {revealed && (
        <>
          <section className="card answer stack-sm">
            {answer.trim() && <Block title="Ваш ответ сейчас" text={answer} />}
            <Block title="Своими словами" text={c.own_explanation} />
            <Block title="Пример" text={c.example} />
            <Block
              title="Отличие от похожего"
              text={[c.contrast_concept && `${c.contrast_concept}.`, c.contrast_note].filter(Boolean).join(' ')}
            />
            <Block title="Употребление" text={c.usage_patterns} />
            <Block title="Контекст" text={c.context_note} />
            {(c.source_definition || c.source_reference) && (
              <details>
                <summary>Справка из источника</summary>
                <Block title="" text={c.source_definition} />
                {c.source_reference && <p className="muted small">{c.source_reference}</p>}
              </details>
            )}
          </section>

          {item.retry ? (
            <button className="btn btn-primary btn-lg" onClick={next}>
              Дальше
            </button>
          ) : (
            <div className="ratings">
              <p className="muted small center">Насколько точно вы воспроизвели?</p>
              <div className="rating-grid">
                {RATINGS.map((r, i) => (
                  <button key={r} className={`btn rating-btn rating-${r}`} disabled={busy} onClick={() => rate(r)}>
                    <span>{RATING_LABELS[r]}</span>
                    <span className="small muted">
                      <span className="hide-mobile">{i + 1} · </span>
                      {preview[r] === 1 ? 'завтра' : `через ${pluralDays(preview[r])}`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Block({ title, text }: { title: string; text: string }) {
  if (!text.trim()) return null;
  return (
    <div className="block">
      {title && <p className="block-title">{title}</p>}
      <p className="block-text">{text}</p>
    </div>
  );
}

function Summary({ done, day }: { done: Done[]; day: string }) {
  if (done.length === 0) {
    return (
      <div className="stack">
        <section className="card hero">
          <p className="hero-title">Повторять нечего</p>
          <p className="muted">На сегодня очередь пуста.</p>
          <button className="btn btn-primary" onClick={() => navigate('/')}>На главную</button>
        </section>
      </div>
    );
  }
  const unique = new Map<string, Done>();
  done.forEach((d) => unique.set(d.term, unique.get(d.term) ?? d));
  const counts = RATINGS.map((r) => ({ r, n: [...unique.values()].filter((d) => d.rating === r).length }));
  return (
    <div className="stack">
      <section className="card hero">
        <p className="hero-title">Сессия завершена</p>
        <p className="muted">Воспроизведено понятий: {unique.size}</p>
        <div className="summary-counts">
          {counts.map(({ r, n }) => (
            <span key={r} className={`rating rating-${r}`}>
              {RATING_LABELS[r]}: {n}
            </span>
          ))}
        </div>
      </section>
      <section className="stack-sm">
        <h2>Следующие сроки</h2>
        <ul className="history">
          {[...unique.values()].map((d) => (
            <li key={d.term}>
              <strong>{d.term}</strong>
              <span className="muted">{describeDue(d.due, day)}</span>
            </li>
          ))}
        </ul>
      </section>
      <p className="muted small">Забытое — не провал, а сигнал: такие понятия вернутся раньше.</p>
      <button className="btn btn-primary" onClick={() => navigate('/')}>На главную</button>
    </div>
  );
}
