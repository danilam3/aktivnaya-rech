import { useEffect, useState } from 'react';
import { lookupWord, type LookupResult } from '../data/dictionary';
import { LANG_NAMES, type DictMeaning } from '../domain/wiktionary';

type State =
  | { kind: 'idle' }
  | { kind: 'loading'; query: string }
  | { kind: 'done'; query: string; result: LookupResult }
  | { kind: 'error'; query: string; message: string };

const SHOW_FIRST = 5;

const gramotaUrl = (q: string) => `https://gramota.ru/poisk?query=${encodeURIComponent(q)}&mode=slovari`;

export function formatMeaning(m: DictMeaning): string {
  return m.labels.length ? `(${m.labels.join(', ')}) ${m.definition}` : m.definition;
}

/**
 * Поиск значения в Викисловаре. Результат — справка: выбранное значение
 * попадает в «Определение из источника», а не в собственное объяснение.
 */
export function DictionaryPanel({
  term,
  hasDefinition,
  onPick,
}: {
  term: string;
  hasDefinition: boolean;
  onPick: (text: string, url: string) => void;
}) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [picked, setPicked] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);

  // Термин изменился — старые результаты больше не относятся к нему.
  useEffect(() => {
    setState((s) => (s.kind !== 'idle' && s.query !== term.trim() ? { kind: 'idle' } : s));
  }, [term]);

  async function search(q: string) {
    setPicked(null);
    setShowAll(false);
    setState({ kind: 'loading', query: q });
    try {
      const result = await lookupWord(q);
      setState({ kind: 'done', query: term.trim(), result });
    } catch (e) {
      setState({ kind: 'error', query: term.trim(), message: e instanceof Error ? e.message : 'Ошибка словаря.' });
    }
  }

  const q = term.trim();
  const fallbackLinks = (
    <p className="small">
      Поискать самостоятельно:{' '}
      <a href={`https://ru.wiktionary.org/w/index.php?search=${encodeURIComponent(q)}`} target="_blank" rel="noreferrer noopener">
        Викисловарь ↗
      </a>{' '}
      ·{' '}
      <a href={gramotaUrl(q)} target="_blank" rel="noreferrer noopener">
        Грамота.ру ↗
      </a>
    </p>
  );

  return (
    <div className="dict stack-sm">
      <button
        type="button"
        className="btn dict-btn"
        disabled={!q || state.kind === 'loading'}
        onClick={() => search(q)}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
          <path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 5v16M8 7h7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {state.kind === 'loading' ? 'Ищу в словаре…' : 'Найти в словаре'}
      </button>
      {!q && <p className="muted small">Введите термин выше, чтобы найти его значение.</p>}

      {state.kind === 'error' && (
        <div className="dict-box">
          <p className="warn">{state.message}</p>
          {fallbackLinks}
        </div>
      )}

      {state.kind === 'done' && !state.result.entry && (
        <div className="dict-box stack-sm">
          <p>
            В Викисловаре нет статьи «{state.query}»
            {state.result.suggestions.length > 0 ? '. Попробуйте:' : '.'}
          </p>
          {state.result.suggestions.length > 0 && (
            <div className="chips chips-wrap">
              {state.result.suggestions.map((s) => (
                <button key={s} type="button" className="chip" onClick={() => search(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
          {fallbackLinks}
        </div>
      )}

      {state.kind === 'done' && state.result.entry && (
        <div className="dict-box stack-sm">
          <p className="dict-head">
            <strong>{state.result.entry.title}</strong>
            {state.result.entry.lang !== 'ru' && (
              <span className="badge">{LANG_NAMES[state.result.entry.lang] ?? state.result.entry.lang}</span>
            )}
            <span className="muted small">
              · {state.result.entry.meanings.length}{' '}
              {plural(state.result.entry.meanings.length, 'значение', 'значения', 'значений')}
            </span>
          </p>
          <ol className="dict-list">
            {state.result.entry.meanings.slice(0, showAll ? undefined : SHOW_FIRST).map((m, i) => (
              <li key={i} className={picked === i ? 'dict-picked' : ''}>
                <p>
                  {m.homonym && <span className="dict-homonym">{m.homonym}</span>}
                  {m.labels.map((l) => (
                    <span key={l} className="dict-label">
                      {l}
                    </span>
                  ))}
                  {m.definition}
                </p>
                {m.examples[0] && <p className="dict-example">{m.examples[0]}</p>}
                {m.synonyms.length > 0 && <p className="muted small">Синонимы: {m.synonyms.join(', ')}</p>}
                <button
                  type="button"
                  className={`btn btn-sm ${picked === i ? '' : 'btn-primary'}`}
                  disabled={picked === i}
                  onClick={() => {
                    onPick(formatMeaning(m), state.result.url);
                    setPicked(i);
                  }}
                >
                  {picked === i ? '✓ Взято в справку' : hasDefinition ? 'Заменить справку на это' : 'Взять это значение'}
                </button>
              </li>
            ))}
          </ol>
          {!showAll && state.result.entry.meanings.length > SHOW_FIRST && (
            <button type="button" className="btn btn-sm" onClick={() => setShowAll(true)}>
              Показать ещё {state.result.entry.meanings.length - SHOW_FIRST}
            </button>
          )}
          <p className="muted small">
            Источник:{' '}
            <a href={state.result.url} target="_blank" rel="noreferrer noopener">
              Викисловарь ↗
            </a>
            , лицензия CC BY-SA. Это справка — своё объяснение напишите ниже сами.
          </p>
        </div>
      )}
    </div>
  );
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
