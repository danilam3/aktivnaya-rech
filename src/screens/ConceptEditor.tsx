import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '../data/db';
import { activateConcept, deleteConcept, emptyConcept, getSettings, restoreConcept, saveConcept, setStatus } from '../data/repo';
import { describeDue, today as todayOf } from '../domain/dates';
import { normalizeTerm } from '../domain/parseImport';
import { RATING_LABELS, type Concept } from '../domain/types';
import { StatusBadge } from '../ui/common';
import { navigate } from '../ui/router';
import { errorText, toast } from '../ui/toast';
import { AutoTextarea } from '../ui/AutoTextarea';
import { DictionaryPanel } from '../ui/DictionaryPanel';

const PROMPT_LABELS = { explain: 'объяснение', example: 'пример', contrast: 'отличие', use: 'употребление' } as const;

type TextField = Exclude<keyof Concept, 'tags' | 'status' | 'id' | 'created_at' | 'updated_at' | 'archived_at'>;

export function ConceptEditor({ id }: { id: string }) {
  const isNew = id === 'new';
  const [draft, setDraft] = useState<Concept | null>(isNew ? emptyConcept() : null);
  const [tagsText, setTagsText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (isNew) return;
    db.concepts.get(id).then((c) => {
      if (!c) return setMissing(true);
      setDraft(c);
      setTagsText(c.tags.join(', '));
    });
  }, [id, isNew]);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const meta = useLiveQuery(async () => {
    const s = await getSettings();
    return {
      day: todayOf(new Date(), s.day_boundary_hour),
      state: await db.reviewStates.get(id),
      attempts: await db.attempts.where('concept_id').equals(id).reverse().sortBy('occurred_at'),
      sessions: (await db.practiceSessions.orderBy('completed_at').reverse().toArray()).filter((s) => s.concept_ids.includes(id)),
    };
  }, [id]);

  if (missing) {
    return (
      <div className="stack">
        <p>Понятие не найдено — возможно, оно удалено.</p>
        <button className="btn" onClick={() => navigate('/concepts')}>К списку</button>
      </div>
    );
  }
  if (!draft) return null;

  const set = (field: TextField) => (e: { target: { value: string } }) => {
    setDraft({ ...draft, [field]: e.target.value });
    setDirty(true);
  };
  const current = (): Concept => ({
    ...draft,
    tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
  });

  const copiedFromSource =
    draft.own_explanation.trim().length > 20 &&
    normalizeTerm(draft.own_explanation) === normalizeTerm(draft.source_definition);

  async function run(action: () => Promise<unknown>, okText: string, after?: () => void) {
    setBusy(true);
    try {
      await action();
      setDirty(false);
      toast(okText);
      after?.();
    } catch (e) {
      toast(`Не сохранено: ${errorText(e)}`, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    run(() => saveConcept(current()), 'Сохранено', () => {
      if (isNew) navigate(`/concept/${draft.id}`);
    });

  const activate = () =>
    run(() => activateConcept(current()), 'Готово! Первое воспроизведение — завтра.', () => navigate('/inbox'));

  async function remove() {
    if (!confirm(`Удалить «${draft!.term}» вместе с историей повторений?`)) return;
    const snap = await deleteConcept(draft!.id);
    setDirty(false);
    navigate('/concepts');
    if (snap) toast(`«${draft!.term}» удалено`, { action: { label: 'Вернуть', run: () => restoreConcept(snap) } });
  }

  const changeStatus = (status: Concept['status'], text: string) =>
    run(async () => {
      if (dirty) await saveConcept(current());
      await setStatus(draft.id, status);
      const fresh = await db.concepts.get(draft.id);
      if (fresh) setDraft(fresh);
    }, text);

  const isDraft = draft.status === 'draft';
  const st = meta?.state;

  return (
    <div className="stack editor">
      <header className="page-header">
        <div>
          <button className="link-back" onClick={() => history.length > 1 ? history.back() : navigate('/concepts')}>
            ← Назад
          </button>
          <h1>{isNew ? 'Новое понятие' : draft.term || 'Без названия'}</h1>
          {!isNew && (
            <p className="muted">
              <StatusBadge status={draft.status} />
              {st && (draft.status === 'learning' || draft.status === 'mastered') && meta && (
                <> · повтор {describeDue(st.due_date, meta.day)}</>
              )}
            </p>
          )}
        </div>
      </header>

      <section className="card stack-sm">
        <h2>Что встретилось</h2>
        <Field label="Термин *" value={draft.term} onChange={set('term')} single autoFocus={isNew} />
        <Field label="Контекст — где встретилось и в каком смысле" value={draft.context_note} onChange={set('context_note')} />
      </section>

      <section className="card stack-sm section-source">
        <h2>Справка</h2>
        <p className="muted small">Значение из словаря. При повторении это материал для сверки, а не ваш ответ.</p>
        <DictionaryPanel
          term={draft.term}
          hasDefinition={!!draft.source_definition.trim()}
          onPick={(text, url) => {
            // Справка заменяется целиком — источник должен соответствовать новому тексту.
            setDraft({ ...draft, source_definition: text, source_reference: url });
            setDirty(true);
            toast('Значение добавлено в справку. Не забудьте сохранить.');
          }}
        />
        <Field label="Определение из источника" value={draft.source_definition} onChange={set('source_definition')} />
        <Field label="Источник — ссылка или название" value={draft.source_reference} onChange={set('source_reference')} single />
        {/^https?:\/\//.test(draft.source_reference.trim()) && (
          <a className="small" href={draft.source_reference.trim()} target="_blank" rel="noreferrer noopener">
            Открыть источник ↗
          </a>
        )}
      </section>

      <section className="card stack-sm section-own">
        <h2>Своими словами</h2>
        <p className="muted small">Закройте источник и объясните сами — так, как сказали бы другу.</p>
        <Field label="Объяснение своими словами *" value={draft.own_explanation} onChange={set('own_explanation')} rows={3} />
        {copiedFromSource && (
          <p className="warn small">Объяснение совпадает с определением из источника. Попробуйте переформулировать сами.</p>
        )}
        <Field label="Свой пример" value={draft.example} onChange={set('example')} />
        <div className="grid-2">
          <Field label="Похожее понятие" value={draft.contrast_concept} onChange={set('contrast_concept')} single />
          <Field label="Чем отличается" value={draft.contrast_note} onChange={set('contrast_note')} />
        </div>
        <Field label="Как употреблять — 1–3 фразы или сочетания" value={draft.usage_patterns} onChange={set('usage_patterns')} rows={3} />
        <label className="field">
          <span className="label">Теги через запятую</span>
          <input value={tagsText} onChange={(e) => { setTagsText(e.target.value); setDirty(true); }} placeholder="психология, работа" />
        </label>
      </section>

      <div className="actions sticky-actions">
        {isDraft || isNew ? (
          <>
            <button className="btn btn-primary" disabled={busy} onClick={activate}>
              В повторение
            </button>
            <button className="btn" disabled={busy} onClick={save}>
              Сохранить
            </button>
          </>
        ) : (
          <button className="btn btn-primary" disabled={busy || !dirty} onClick={save}>
            {dirty ? 'Сохранить' : 'Сохранено'}
          </button>
        )}
      </div>

      {!isNew && (
        <section className="stack-sm">
          <div className="actions">
            {draft.status === 'snoozed' || draft.status === 'archived' ? (
              <button className="btn btn-sm" onClick={() => changeStatus('learning', 'Возвращено')}>
                Вернуть в работу
              </button>
            ) : (
              <>
                <button className="btn btn-sm" onClick={() => changeStatus('snoozed', 'Отложено — в очередь не попадёт')}>
                  Отложить
                </button>
                <button className="btn btn-sm" onClick={() => changeStatus('archived', 'Перенесено в архив')}>
                  В архив
                </button>
              </>
            )}
            <button className="btn btn-sm btn-danger" onClick={remove}>
              Удалить
            </button>
          </div>

          {meta && meta.attempts.length > 0 && (
            <>
              <h2>История воспроизведений</h2>
              <ul className="history">
                {meta.attempts.map((a) => (
                  <li key={a.id}>
                    <span>{new Date(a.occurred_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</span>
                    <span className={`rating rating-${a.rating}`}>{RATING_LABELS[a.rating]}</span>
                    <span className="muted">{PROMPT_LABELS[a.prompt_type]}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {meta && meta.sessions.length > 0 && (
            <>
              <h2>Практика с этим понятием</h2>
              <ul className="history">
                {meta.sessions.map((s) => (
                  <li key={s.id}>
                    <span>{new Date(s.completed_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</span>
                    <span>{s.mode === 'oral' ? 'устно' : 'письменно'}</span>
                    <span className={s.weak_concept_ids.includes(id) ? 'warn' : 'muted'}>
                      {s.weak_concept_ids.includes(id) ? 'были ошибки' : 'без ошибок'}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  single?: boolean;
  rows?: number;
  autoFocus?: boolean;
}) {
  return (
    <label className="field">
      <span className="label">{props.label}</span>
      {props.single ? (
        <input value={props.value} onChange={props.onChange} autoFocus={props.autoFocus} />
      ) : (
        <AutoTextarea value={props.value} onChange={props.onChange} rows={props.rows ?? 2} />
      )}
    </label>
  );
}
