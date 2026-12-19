import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../data/db';
import { addDrafts, addExample, deleteConcept, restoreConcept, setStatus } from '../data/repo';
import { parseImport } from '../domain/parseImport';
import { EmptyState, PageHeader } from '../ui/common';
import { navigate } from '../ui/router';
import { errorText, toast } from '../ui/toast';

export function Inbox() {
  const [text, setText] = useState('');
  // Строки, где пользователь изменил выбор по умолчанию (по умолчанию дубли не выбраны).
  const [flipped, setFlipped] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);

  const allTerms = useLiveQuery(() => db.concepts.toArray().then((cs) => cs.map((c) => c.term)), []);
  const drafts = useLiveQuery(() => db.concepts.where('status').equals('draft').sortBy('created_at'), []);

  const parsed = useMemo(() => parseImport(text, allTerms ?? []), [text, allTerms]);
  const isSelected = (i: number) => flipped.has(i) === parsed[i].duplicate;
  const selected = parsed.filter((_, i) => isSelected(i));

  function toggle(i: number) {
    setFlipped((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  async function add() {
    setSaving(true);
    try {
      const n = await addDrafts(selected);
      setText('');
      setFlipped(new Set());
      toast(`Добавлено черновиков: ${n}`);
    } catch (e) {
      toast(`Не удалось сохранить: ${errorText(e)}`, { kind: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string, term: string) {
    try {
      const snap = await deleteConcept(id);
      if (snap) toast(`«${term}» удалено`, { action: { label: 'Вернуть', run: () => restoreConcept(snap) } });
    } catch (e) {
      toast(errorText(e), { kind: 'error' });
    }
  }

  return (
    <div className="stack">
      <PageHeader title="Входящие" subtitle="Сюда попадают слова из заметок. Разберите полезные, остальные смело удаляйте." />

      <section className="card stack-sm">
        <label htmlFor="paste" className="label">
          Вставьте список из заметок
        </label>
        <textarea
          id="paste"
          rows={5}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setFlipped(new Set());
          }}
          placeholder={'апофения — в подкасте про конспирологию\nэвристика доступности\nкаузальный: «каузальная связь» в статье'}
        />
        <p className="muted small">Одна строка — одно понятие. Всё после «—», «-» или «:» станет контекстом.</p>

        {parsed.length > 0 && (
          <>
            <ul className="preview">
              {parsed.map((p, i) => (
                <li key={i}>
                  <label className="check">
                    <input type="checkbox" checked={isSelected(i)} onChange={() => toggle(i)} />
                    <span>
                      <strong>{p.term}</strong>
                      {p.context && <span className="muted"> — {p.context}</span>}
                      {p.duplicate && <span className="badge badge-snoozed">уже есть</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <button className="btn btn-primary" disabled={!selected.length || saving} onClick={add}>
              {saving ? 'Сохраняю…' : `Добавить ${selected.length} в черновики`}
            </button>
          </>
        )}
      </section>

      <section className="stack-sm">
        <h2>Ждут разбора {drafts && drafts.length > 0 && <span className="count">{drafts.length}</span>}</h2>
        {drafts && drafts.length === 0 && (
          <EmptyState title="Входящие пусты">
            <p className="muted">Записывайте слова в заметки на телефоне и вставляйте их сюда.</p>
            {allTerms?.length === 0 && (
              <button
                className="btn"
                style={{ alignSelf: 'center', marginTop: 8 }}
                onClick={() => addExample().then(() => toast('Пример добавлен'))}
              >
                Добавить пример
              </button>
            )}
          </EmptyState>
        )}
        <ul className="list">
          {drafts?.map((c) => (
            <li key={c.id} className="row">
              <button className="row-main" onClick={() => navigate(`/concept/${c.id}`)}>
                <span className="row-title">{c.term}</span>
                {c.context_note && <span className="row-sub">{c.context_note}</span>}
              </button>
              <div className="row-actions">
                <button className="btn btn-primary btn-sm" onClick={() => navigate(`/concept/${c.id}`)}>
                  Разобрать
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => setStatus(c.id, 'snoozed').then(() => toast(`«${c.term}» отложено`))}
                >
                  Отложить
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => remove(c.id, c.term)} aria-label={`Удалить ${c.term}`}>
                  Не нужно
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
