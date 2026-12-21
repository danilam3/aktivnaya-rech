import { useCallback, useEffect, useRef, useState } from 'react';
import { getQueue, getSettings, recordReview, type QueueItem } from '../data/repo';
import { describeDue, pluralDays, today as todayOf } from '../domain/dates';
import { buildQuestion, hasHint, hidesTerm, hintFor, pickPrompt, retryPrompt } from '../domain/prompts';
import { previewIntervals } from '../domain/scheduler';
import { RATING_LABELS, type AppSettings, type PromptType, type Rating } from '../domain/types';
import { navigate } from '../ui/router';
import { errorText, toast } from '../ui/toast';
import { AutoTextarea } from '../ui/AutoTextarea';

interface SessionItem extends QueueItem {
  prompt: PromptType;
  /** Варианты для «одно из двух» — порядок случайный, но не меняется при перерисовке. */
  options: string[];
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
  const [hint, setHint] = useState(false);
  const [done, setDone] = useState<Done[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([getQueue(), getSettings()]).then(([q, s]) => {
      setSettings(s);
      setQueue(
        q.items.map((i) => {
          const options = i.neighbour ? [i.concept.term, i.neighbour.term] : [];
          if (Math.random() < 0.5) options.reverse();
          return { ...i, options, prompt: pickPrompt(i.concept, i.neighbour, i.state.stability, i.history) };
        }),
      );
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
    setHint(false);
  }, []);

  const rate = useCallback(
    async (rating: Rating) => {
      if (!item || busy) return;
      setBusy(true);
      try {
        const r = await recordReview(item.concept.id, rating, item.prompt, answer.trim(), responseSec.current, hint);
        setDone((d) => [...d, { term: item.concept.term, rating, due: r.state.due_date }]);
        if (r.mastered) toast(`«${item.concept.term}» закреплено`);
        if (rating === 'again') {
          setQueue((q) => (q ? [...q.slice(1), { ...item, retry: true, prompt: retryPrompt(item.concept) }] : q));
          setRevealed(false);
          setAnswer('');
          setHint(false);
        } else {
          next();
        }
      } catch (e) {
        toast(`Оценка не сохранена: ${errorText(e)}`, { kind: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [item, busy, answer, hint, next],
  );

  // Клавиатура на ноутбуке: пробел — показать, 1–4 — оценка.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;
      // Кнопка в фокусе сама обработает пробел и Enter.
      if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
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
  const question = buildQuestion(item.prompt, c, item.neighbour) ?? buildQuestion('explain', c, null)!;
  const termHidden = hidesTerm(item.prompt) && !revealed;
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
        {!termHidden && <h1 className="term">{c.term}</h1>}
        {question.quote && <blockquote className="prompt-quote">{question.quote}</blockquote>}
        <p className="prompt-text">{question.text}</p>
        {revealed && item.prompt === 'choose' && answer && (
          <p className={answer === c.term ? 'rating-good' : 'rating-again'}>
            {answer === c.term ? 'Верно.' : `Вы выбрали «${answer}».`}
          </p>
        )}
        {!revealed && (
          <>
            {item.prompt === 'choose' ? (
              <div className="choice">
                {item.options.map((o) => (
                  <button
                    key={o}
                    className="btn"
                    onClick={() => {
                      setAnswer(o);
                      reveal();
                    }}
                  >
                    {o}
                  </button>
                ))}
              </div>
            ) : hidesTerm(item.prompt) ? (
              <input
                key={`${c.id}-${item.prompt}`}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) reveal();
                }}
                placeholder="Вслух, мысленно или письменно"
                aria-label="Ваш ответ"
                autoComplete="off"
                autoCapitalize="none"
              />
            ) : (
              <AutoTextarea
                rows={3}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder={
                  item.prompt === 'sentence' && !item.retry
                    ? 'Записанное предложение сохранится в карточке.'
                    : 'Можно ответить вслух или мысленно. Записать — по желанию.'
                }
                aria-label="Ваш ответ"
              />
            )}
            {hasHint(item.prompt) &&
              (hint ? (
                <p className="muted">
                  Первая буква: <strong>{hintFor(c)}</strong>
                </p>
              ) : (
                <button className="btn btn-sm hint-btn" onClick={() => setHint(true)}>
                  Подсказать первую букву
                </button>
              ))}
            <button className={`btn btn-lg ${item.prompt === 'choose' ? '' : 'btn-primary'}`} onClick={reveal}>
              {item.prompt === 'choose' ? 'Не знаю' : termHidden ? 'Показать ответ' : 'Показать материалы для сверки'}
            </button>
            <p className="muted small hide-mobile">Пробел — показать, затем 1–4 — оценка</p>
          </>
        )}
      </section>

      {revealed && (
        <>
          <section className="card answer stack-sm">
            {answer.trim() && item.prompt !== 'choose' && <Block title="Ваш ответ сейчас" text={answer} />}
            <Block title="Своими словами" text={c.own_explanation} />
            <Block title="Фраза из источника" text={c.source_sentence} />
            <Block title="Пример" text={c.example} />
            <Block
              title="Отличие от похожего"
              text={[c.contrast_concept && `${c.contrast_concept}.`, c.contrast_note].filter(Boolean).join(' ')}
            />
            <Block title="Употребление" text={c.usage_patterns} />
            <Block title="Мои предложения" text={c.personal_examples.slice(-3).map((e) => e.text).join('\n')} />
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
