import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '../data/db';
import { activateConcept, deleteConcept, emptyConcept, getSettings, restoreConcept, saveConcept, setStatus } from '../data/repo';
import { describeDue, today as todayOf } from '../domain/dates';
import { maskTerms } from '../domain/mask';
import { normalizeTerm } from '../domain/parseImport';
import { PROMPT_LABELS, findNeighbour } from '../domain/prompts';
import { KIND_LABELS, RATING_LABELS, type Concept, type ConceptKind } from '../domain/types';
import { StatusBadge } from '../ui/common';
import { navigate } from '../ui/router';
import { errorText, toast } from '../ui/toast';
import { AutoTextarea } from '../ui/AutoTextarea';
import { DictionaryPanel } from '../ui/DictionaryPanel';

const KIND_HINTS: Record<ConceptKind, string> = {
  word: 'Упражнения: вспомнить слово по смыслу, вставить во фразу, составить своё предложение.',
  concept: 'Упражнения: объяснить, узнать по примеру, отличить от похожего.',
};

type TextField = {
  [K in keyof Concept]: string extends Concept[K] ? (Concept[K] extends string ? K : never) : never;
}[keyof Concept];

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

  const others = useLiveQuery(() => db.concepts.filter((c) => c.id !== draft?.id).toArray(), [draft?.id]) ?? [];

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
  const patch = (p: Partial<Concept>) => {
    setDraft({ ...draft, ...p });
    setDirty(true);
  };
  const isWord = draft.kind === 'word';
  const neighbour = findNeighbour(draft, others);
  const sentenceMissesTerm =
    !!draft.term.trim() && !!draft.source_sentence.trim() && maskTerms(draft.source_sentence, [draft.term]).hits === 0;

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
          <h1>{isNew ? (isWord ? 'Новое слово' : 'Новое понятие') : draft.term || 'Без названия'}</h1>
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
        <div className="segmented segmented-wide" role="radiogroup" aria-label="Тип карточки">
          {(['word', 'concept'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={draft.kind === k}
              className={draft.kind === k ? 'on' : ''}
              onClick={() => draft.kind !== k && patch({ kind: k })}
            >
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
        <p className="muted small">{KIND_HINTS[draft.kind]}</p>
        <Field label={isWord ? 'Слово *' : 'Термин *'} value={draft.term} onChange={set('term')} single autoFocus={isNew} />
        {isWord && (
          <>
            <Field label="Фраза, в которой встретилось слово" value={draft.source_sentence} onChange={set('source_sentence')} />
            {sentenceMissesTerm && (
              <p className="warn small">В этой фразе не видно слова «{draft.term.trim()}» — упражнения с пропуском не будет.</p>
            )}
          </>
        )}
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
          <div className="stack-sm">
            <label className="field">
              <span className="label">{isWord ? 'Похожее слово' : 'Похожее понятие'}</span>
              <input
                list="other-terms"
                value={draft.contrast_concept}
                onChange={(e) => {
                  const contrast_concept = e.target.value;
                  const found = findNeighbour({ ...draft, contrast_concept, contrast_concept_id: null }, others);
                  patch({ contrast_concept, contrast_concept_id: found?.id ?? null });
                }}
              />
              <datalist id="other-terms">
                {others.map((o) => (
                  <option key={o.id} value={o.term} />
                ))}
              </datalist>
            </label>
            {neighbour && (
              <p className="muted small">Связано с карточкой «{neighbour.term}». Когда обе будут в повторении, появится вопрос «одно из двух».</p>
            )}
          </div>
          <Field label="Чем отличается" value={draft.contrast_note} onChange={set('contrast_note')} />
        </div>
        <Field label="Как употреблять — 1–3 фразы или сочетания" value={draft.usage_patterns} onChange={set('usage_patterns')} rows={3} />
        {draft.personal_examples.length > 0 && (
          <div className="field">
            <span className="label">Мои предложения из упражнений</span>
            <ul className="history">
              {draft.personal_examples.map((e, i) => (
                <li key={e.created_at}>
                  <span>{e.text}</span>
                  <button
                    type="button"
                    className="link-plain"
                    aria-label={`Убрать предложение: ${e.text}`}
                    onClick={() => patch({ personal_examples: draft.personal_examples.filter((_, j) => j !== i) })}
                  >
                    Убрать
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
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
                    <span className="muted">{PROMPT_LABELS[a.prompt_type]}{a.used_hint ? ', с подсказкой' : ''}</span>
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
