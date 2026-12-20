import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../data/db';
import { getQueue, getSettings } from '../data/repo';
import { formatDate, today as todayOf } from '../domain/dates';
import { computeStats, ratingSum, type PeriodStats } from '../domain/stats';
import { RATING_LABELS, STATUS_LABELS, type ConceptStatus, type Rating } from '../domain/types';
import { PageHeader } from '../ui/common';
import { formatClock } from '../ui/practiceParts';
import { navigate } from '../ui/router';

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const sec = (x: number | null) => (x === null ? '—' : `${x < 10 ? x.toFixed(1) : Math.round(x)} с`);
const RATINGS: Rating[] = ['again', 'hard', 'good', 'easy'];
const STATUSES: ConceptStatus[] = ['draft', 'learning', 'mastered', 'snoozed', 'archived'];

export function Progress() {
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const data = useLiveQuery(async () => {
    const settings = await getSettings();
    const day = todayOf(new Date(), settings.day_boundary_hour);
    const [attempts, sessions, concepts, states, queue] = await Promise.all([
      db.attempts.toArray(),
      db.practiceSessions.orderBy('completed_at').reverse().toArray(),
      db.concepts.toArray(),
      db.reviewStates.toArray(),
      getQueue(),
    ]);
    const stats = computeStats({ attempts, sessions, concepts, states, today: day, dayBoundaryHour: settings.day_boundary_hour });
    const activeIds = new Set(concepts.filter((c) => c.status === 'learning' || c.status === 'mastered').map((c) => c.id));
    const overdue = states.filter((s) => activeIds.has(s.concept_id) && s.due_date < day).length;
    const statusCounts = Object.fromEntries(STATUSES.map((s) => [s, concepts.filter((c) => c.status === s).length]));
    const termById = new Map(concepts.map((c) => [c.id, c.term]));
    return { day, stats, queue, overdue, statusCounts, sessions: sessions.slice(0, 10), termById, total: activeIds.size };
  });

  if (!data) return null;
  const { stats, queue, overdue, statusCounts, sessions, termById, total } = data;
  const p: PeriodStats = stats[period];
  const maxDay = Math.max(1, ...stats.days.map((d) => d.reviews + d.practice));

  return (
    <div className="stack">
      <PageHeader
        title="Прогресс"
        subtitle="Что вы делаете и насколько точно вспоминаете, а не сколько карточек накопили."
        action={
          <button className="btn btn-sm btn-ghost" onClick={() => navigate('/settings')} aria-label="Настройки">
            Настройки
          </button>
        }
      />

      <section className="grid-3 stat-row">
        <Stat value={queue.items.length} label="ждут сегодня" />
        <Stat value={queue.doneToday} label="сделано сегодня" />
        <Stat value={overdue} label="просрочено" warn={overdue > 0} />
      </section>

      <section className="card stack-sm">
        <div className="row-head">
          <h2>Воспроизведение</h2>
          <div className="segmented" role="radiogroup" aria-label="Период">
            {(['week', 'month'] as const).map((k) => (
              <button key={k} role="radio" aria-checked={period === k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>
                {k === 'week' ? '7 дней' : '30 дней'}
              </button>
            ))}
          </div>
        </div>
        <dl className="kv">
          <div>
            <dt>Успешность</dt>
            <dd>{pct(p.successRate)}</dd>
            <dd className="muted small">«Вспомнил» и «Легко» среди всех ответов</dd>
          </div>
          <div>
            <dt>Время до ответа</dt>
            <dd>{sec(p.medianResponseSec)}</dd>
            <dd className="muted small">медиана; смотрите вместе с успешностью</dd>
          </div>
          <div>
            <dt>Повторений</dt>
            <dd>{p.reviews}</dd>
            <dd className="muted small">активных дней: {p.activeDays}</dd>
          </div>
          <div>
            <dt>Практика</dt>
            <dd>
              {p.oral} устно
            </dd>
            <dd className="kv-sub">{p.written} письменно</dd>
          </div>
        </dl>
        {p.reviews > 0 && (
          <>
            <div className="stacked-bar" aria-hidden>
              {RATINGS.map((r) =>
                p.ratings[r] ? <div key={r} className={`seg seg-${r}`} style={{ flex: p.ratings[r] }} /> : null,
              )}
            </div>
            <ul className="legend">
              {RATINGS.map((r) => (
                <li key={r}>
                  <span className={`dot seg-${r}`} /> {RATING_LABELS[r]}: <strong>{p.ratings[r]}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="muted small">Оценки — ваша самопроверка, а не объективный тест.</p>
      </section>

      <section className="card stack-sm">
        <h2>Последние 14 дней</h2>
        <div className="days" role="img" aria-label="Активность по дням: столбик — повторения и практика">
          {stats.days.map((d) => (
            <div key={d.date} className="day" title={`${formatDate(d.date)}: повторений ${d.reviews}, успешно ${d.success}, практик ${d.practice}`}>
              <div className="day-bar">
                <div className="day-fill-practice" style={{ height: `${(d.practice / maxDay) * 100}%` }} />
                <div className="day-fill-fail" style={{ height: `${((d.reviews - d.success) / maxDay) * 100}%` }} />
                <div className="day-fill-ok" style={{ height: `${(d.success / maxDay) * 100}%` }} />
              </div>
              <span className="day-label">{Number(d.date.slice(8))}</span>
            </div>
          ))}
        </div>
        <ul className="legend">
          <li><span className="dot seg-good" /> успешно</li>
          <li><span className="dot seg-again" /> с трудом / не вспомнил</li>
          <li><span className="dot seg-practice" /> практика</li>
        </ul>
        <details>
          <summary>Списком</summary>
          <table className="table">
            <thead>
              <tr><th>День</th><th>Повторений</th><th>Успешно</th><th>Практик</th></tr>
            </thead>
            <tbody>
              {[...stats.days].reverse().map((d) => (
                <tr key={d.date}>
                  <td>{formatDate(d.date)}</td><td>{d.reviews}</td><td>{d.success}</td><td>{d.practice}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>

      <section className="card stack-sm">
        <h2>Слабые места</h2>
        {stats.weak.length === 0 ? (
          <p className="muted">Пока нет понятий, которые часто забываются.</p>
        ) : (
          <ul className="history">
            {stats.weak.map((w) => (
              <li key={w.concept.id}>
                <button className="link-plain" onClick={() => navigate(`/concept/${w.concept.id}`)}>
                  {w.concept.term}
                </button>
                <span className="muted small">
                  {[
                    w.recentFails && `трудно за месяц: ${w.recentFails}`,
                    w.lapses && `срывов: ${w.lapses}`,
                    w.weakInPractice && `ошибки в практике: ${w.weakInPractice}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card stack-sm">
        <h2>Понятия</h2>
        <dl className="kv kv-compact">
          {STATUSES.map((s) => (
            <div key={s}>
              <dt>{STATUS_LABELS[s]}</dt>
              <dd>{statusCounts[s]}</dd>
            </div>
          ))}
        </dl>
        <p className="muted small">
          Успешно вспомнили после паузы: от 7 дней — {stats.retained.d7}, от 14 — {stats.retained.d14}, от 30 —{' '}
          {stats.retained.d30} из {total} понятий в работе.
        </p>
        {stats.recallNow !== null && (
          <p className="muted small">
            Если спросить прямо сейчас, вы вспомните примерно {pct(stats.recallNow)} понятий, которые уже повторяли, — это
            расчёт по вашим прошлым ответам.
          </p>
        )}
      </section>

      <section className="stack-sm">
        <h2>Последние практики</h2>
        {sessions.length === 0 ? (
          <p className="muted">
            Ещё не было. <button className="link-plain" onClick={() => navigate('/practice')}>Начать практику →</button>
          </p>
        ) : (
          <ul className="list">
            {sessions.map((s) => {
              const r = ratingSum({ ...s.self_ratings });
              const terms = s.concept_ids.map((id) => termById.get(id)).filter(Boolean);
              return (
                <li key={s.id}>
                  <details className="row session-row">
                    <summary>
                      <span className="row-head">
                        <span className="row-title">{terms.length ? terms.join(', ') : s.prompt}</span>
                        <span className="badge">{s.mode === 'oral' ? 'устно' : 'письменно'}</span>
                      </span>
                      <span className="row-meta">
                        {new Date(s.completed_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} ·{' '}
                        {formatClock(s.actual_seconds)}
                        {s.word_count !== null && ` · ${s.word_count} слов`}
                        {r.max > 0 && ` · самооценка ${r.sum}/${r.max}`}
                      </span>
                    </summary>
                    <div className="stack-sm" style={{ marginTop: 10 }}>
                      <p className="muted small">{s.prompt}</p>
                      {s.corrected_content && <p className="block-text">{s.corrected_content}</p>}
                      {s.reflection_note && <p className="small"><strong>Заметка:</strong> {s.reflection_note}</p>}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ value, label, warn }: { value: number; label: string; warn?: boolean }) {
  return (
    <div className="card stat">
      <span className={`tile-number ${warn ? 'warn' : ''}`}>{value}</span>
      <span className="tile-label">{label}</span>
    </div>
  );
}
