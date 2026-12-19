import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '../data/db';
import { getSettings } from '../data/repo';
import { describeDue, today as todayOf } from '../domain/dates';
import { normalizeTerm } from '../domain/parseImport';
import { STATUS_LABELS, type ConceptStatus } from '../domain/types';
import { EmptyState, PageHeader, StatusBadge } from '../ui/common';
import { navigate } from '../ui/router';

type Filter = 'active' | ConceptStatus | 'all';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'active', label: 'В работе' },
  { key: 'draft', label: STATUS_LABELS.draft },
  { key: 'mastered', label: STATUS_LABELS.mastered },
  { key: 'snoozed', label: STATUS_LABELS.snoozed },
  { key: 'archived', label: STATUS_LABELS.archived },
  { key: 'all', label: 'Все' },
];

export function Concepts() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('active');

  const data = useLiveQuery(async () => {
    const settings = await getSettings();
    const day = todayOf(new Date(), settings.day_boundary_hour);
    const concepts = await db.concepts.orderBy('updated_at').reverse().toArray();
    const states = new Map((await db.reviewStates.toArray()).map((s) => [s.concept_id, s]));
    return { day, concepts, states };
  });

  if (!data) return null;
  const q = normalizeTerm(query);
  const list = data.concepts.filter((c) => {
    if (filter === 'active' && c.status !== 'learning' && c.status !== 'mastered') return false;
    if (filter !== 'active' && filter !== 'all' && c.status !== filter) return false;
    if (!q) return true;
    const hay = normalizeTerm([c.term, c.own_explanation, c.context_note, c.source_definition, c.tags.join(' ')].join(' '));
    return hay.includes(q);
  });

  return (
    <div className="stack">
      <PageHeader
        title="Понятия"
        subtitle={`Всего ${data.concepts.length}`}
        action={
          <button className="btn btn-primary" onClick={() => navigate('/concept/new')}>
            + Новое
          </button>
        }
      />
      <input
        type="search"
        className="search"
        placeholder="Поиск по термину, объяснению, тегам"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Поиск понятий"
      />
      <div className="chips" role="tablist" aria-label="Фильтр по статусу">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            role="tab"
            aria-selected={filter === f.key}
            className={`chip ${filter === f.key ? 'chip-on' : ''}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <EmptyState title={query ? 'Ничего не найдено' : 'Здесь пока пусто'}>
          {!query && filter === 'active' && (
            <p className="muted">
              Понятие попадает сюда, когда вы разобрали черновик и нажали «В повторение».
            </p>
          )}
        </EmptyState>
      ) : (
        <ul className="list">
          {list.map((c) => {
            const st = data.states.get(c.id);
            return (
              <li key={c.id}>
                <button className="row row-main row-link" onClick={() => navigate(`/concept/${c.id}`)}>
                  <span className="row-head">
                    <span className="row-title">{c.term}</span>
                    <StatusBadge status={c.status} />
                  </span>
                  <span className="row-sub">{c.own_explanation || c.context_note || '—'}</span>
                  {st && (c.status === 'learning' || c.status === 'mastered') && (
                    <span className={`row-meta ${st.due_date < data.day ? 'warn' : ''}`}>
                      Повтор {describeDue(st.due_date, data.day)}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
