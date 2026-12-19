import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { db } from '../data/db';
import { activeConcepts, newId, savePracticeSession } from '../data/repo';
import { normalizeTerm } from '../domain/parseImport';
import { countWords, ratingSum } from '../domain/stats';
import type { Concept, PracticeMode, PracticeRatings } from '../domain/types';
import { PageHeader } from '../ui/common';
import { ConceptMaterials, Rubric, Segmented, formatClock, useNow } from '../ui/practiceParts';
import { navigate } from '../ui/router';
import { errorText, toast } from '../ui/toast';
import { AutoTextarea } from '../ui/AutoTextarea';

const STORAGE_KEY = 'ar.practice.active';
const PREP_SECONDS = 15;
const ORAL_PLAN = ['Тезис', 'Объяснение', 'Пример', 'Отличие или следствие', 'Вывод'];
const EMPTY_RATINGS: PracticeRatings = { coherence: null, accuracy: null, clarity: null, usage: null };

type TopicKind = 'random' | 'pick' | 'own';

interface Active {
  mode: PracticeMode;
  phase: 'prep' | 'speak' | 'rate' | 'write' | 'check';
  conceptIds: string[];
  prompt: string;
  startedAt: string;
  phaseStartedAt: number;
  prepSeconds: number;
  targetSeconds: number | null;
  wordTarget: number | null;
  actualSeconds: number;
  content: string;
  corrected: string;
  weak: string[];
  ratings: PracticeRatings;
  reflection: string;
}

function loadActive(): Active | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Active) : null;
  } catch {
    return null;
  }
}

function storeActive(a: Active | null) {
  try {
    if (a) localStorage.setItem(STORAGE_KEY, JSON.stringify(a));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* приватный режим — сессия просто не переживёт перезагрузку */
  }
}

function buildPrompt(mode: PracticeMode, concepts: Concept[], own: string): string {
  if (!concepts.length) return own.trim();
  const terms = concepts.map((c) => `«${c.term}»`).join(', ');
  if (mode === 'oral') return `Расскажи про ${terms}: что это, пример из жизни, чем отличается от похожего и где пригодится.`;
  if (concepts.length === 1) return `Объясни ${terms} письменно: смысл своими словами, пример, отличие от похожего и вывод.`;
  return `Напиши связный текст, где естественно используешь ${terms}. Объясни смысл каждого и покажи на примере.`;
}

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function Practice() {
  const [active, setActiveState] = useState<Active | null>(loadActive);
  const [finished, setFinished] = useState<{ mode: PracticeMode; moved: number; score: string } | null>(null);
  const setActive = (a: Active | null) => {
    storeActive(a);
    setActiveState(a);
  };
  const update = (patch: Partial<Active>) => active && setActive({ ...active, ...patch });

  if (finished) {
    return (
      <div className="stack">
        <section className="card hero">
          <p className="hero-title">{finished.mode === 'oral' ? 'Устный ответ сохранён' : 'Письменная работа сохранена'}</p>
          {finished.score && <p className="muted">Самооценка: {finished.score}</p>}
          {finished.moved > 0 && (
            <p className="muted">Слабые понятия ({finished.moved}) вернутся в повторение уже завтра.</p>
          )}
          <div className="actions">
            <button className="btn btn-primary" onClick={() => setFinished(null)}>
              Ещё упражнение
            </button>
            <button className="btn" onClick={() => navigate('/progress')}>
              Прогресс
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (!active) return <Setup onStart={setActive} />;
  return (
    <Session
      active={active}
      update={update}
      onCancel={() => {
        if (confirm('Прервать упражнение? Ничего не сохранится.')) setActive(null);
      }}
      onSaved={(moved, score) => {
        setFinished({ mode: active.mode, moved, score });
        setActive(null);
      }}
    />
  );
}

/* ---------------- Настройка ---------------- */

function Setup({ onStart }: { onStart: (a: Active) => void }) {
  const concepts = useLiveQuery(activeConcepts, []);
  const [mode, setMode] = useState<PracticeMode>('oral');
  const [topic, setTopic] = useState<TopicKind>('random');
  const [own, setOwn] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [oralSec, setOralSec] = useState<number | null>(60);
  const [writeSec, setWriteSec] = useState<number | null>(600);
  const [wordTarget, setWordTarget] = useState<number | null>(150);

  const maxPick = mode === 'oral' ? 1 : 3;
  const list = concepts ?? [];
  const filtered = useMemo(() => {
    const q = normalizeTerm(query);
    return q ? list.filter((c) => normalizeTerm(c.term).includes(q)) : list;
  }, [list, query]);

  function togglePick(id: string) {
    setPicked((p) => {
      if (p.includes(id)) return p.filter((x) => x !== id);
      if (maxPick === 1) return [id];
      return p.length >= maxPick ? p : [...p, id];
    });
  }

  const canStart =
    (topic === 'random' && list.length > 0) || (topic === 'pick' && picked.length > 0) || (topic === 'own' && own.trim());

  function start() {
    let chosen: Concept[] = [];
    if (topic === 'random') chosen = shuffle(list).slice(0, maxPick);
    if (topic === 'pick') chosen = list.filter((c) => picked.includes(c.id)).slice(0, maxPick);
    const now = Date.now();
    onStart({
      mode,
      phase: mode === 'oral' ? 'prep' : 'write',
      conceptIds: chosen.map((c) => c.id),
      prompt: buildPrompt(mode, chosen, own),
      startedAt: new Date(now).toISOString(),
      phaseStartedAt: now,
      prepSeconds: mode === 'oral' ? PREP_SECONDS : 0,
      targetSeconds: mode === 'oral' ? oralSec : writeSec,
      wordTarget: mode === 'written' ? wordTarget : null,
      actualSeconds: 0,
      content: '',
      corrected: '',
      weak: [],
      ratings: EMPTY_RATINGS,
      reflection: '',
    });
  }

  return (
    <div className="stack">
      <PageHeader title="Практика" subtitle="Говорить и писать без подсказок, а потом сверяться." />

      <div className="grid-2 home-tiles">
        {(['oral', 'written'] as PracticeMode[]).map((m) => (
          <button
            key={m}
            className={`card tile mode-tile ${mode === m ? 'mode-on' : ''}`}
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m);
              setPicked((p) => (m === 'oral' ? p.slice(0, 1) : p));
            }}
          >
            <span className="tile-number">{m === 'oral' ? 'Устно' : 'Письменно'}</span>
            <span className="tile-label">
              {m === 'oral' ? 'Ответ вслух на время по плану' : 'Текст по памяти, затем сверка'}
            </span>
          </button>
        ))}
      </div>

      <section className="card stack-sm">
        <Segmented<TopicKind>
          label="Тема"
          value={topic}
          onChange={setTopic}
          options={[
            { value: 'random', label: mode === 'oral' ? 'Случайное понятие' : 'Случайные понятия' },
            { value: 'pick', label: 'Выбрать' },
            { value: 'own', label: 'Своя тема' },
          ]}
        />
        {topic === 'random' && (
          <p className="muted small">
            {list.length
              ? mode === 'oral'
                ? 'Возьмём одно понятие из тех, что в работе.'
                : `Возьмём до трёх понятий из тех, что в работе (сейчас их ${list.length}).`
              : 'Пока нет понятий в работе — разберите черновик или выберите «Своя тема».'}
          </p>
        )}
        {topic === 'pick' && (
          <div className="stack-sm">
            <input
              type="search"
              placeholder="Найти понятие"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Найти понятие"
            />
            <p className="muted small">
              {mode === 'oral' ? 'Выберите одно понятие.' : `Выберите до трёх понятий · выбрано ${picked.length}`}
            </p>
            <ul className="preview pick-list">
              {filtered.map((c) => (
                <li key={c.id}>
                  <label className="check">
                    <input
                      type={maxPick === 1 ? 'radio' : 'checkbox'}
                      name="pick"
                      checked={picked.includes(c.id)}
                      disabled={!picked.includes(c.id) && picked.length >= maxPick && maxPick > 1}
                      onChange={() => togglePick(c.id)}
                    />
                    <span>{c.term}</span>
                  </label>
                </li>
              ))}
              {!filtered.length && <li className="muted small">Ничего не найдено.</li>}
            </ul>
          </div>
        )}
        {topic === 'own' && (
          <label className="field">
            <span className="label">Тема или вопрос</span>
            <AutoTextarea
              rows={2}
              value={own}
              onChange={(e) => setOwn(e.target.value)}
              placeholder="Например: почему люди верят в теории заговора?"
            />
          </label>
        )}
      </section>

      <section className="card stack-sm">
        {mode === 'oral' ? (
          <Segmented<number | null>
            label="Длительность ответа"
            value={oralSec}
            onChange={setOralSec}
            options={[
              { value: 60, label: '60 секунд' },
              { value: 120, label: '2 минуты' },
              { value: null, label: 'Свободно' },
            ]}
          />
        ) : (
          <>
            <Segmented<number | null>
              label="Время"
              value={writeSec}
              onChange={setWriteSec}
              options={[
                { value: 300, label: '5 минут' },
                { value: 600, label: '10 минут' },
                { value: null, label: 'Без лимита' },
              ]}
            />
            <Segmented<number | null>
              label="Цель по словам"
              value={wordTarget}
              onChange={setWordTarget}
              options={[
                { value: 150, label: '150' },
                { value: 250, label: '250' },
                { value: null, label: 'Без цели' },
              ]}
            />
          </>
        )}
        <button className="btn btn-primary btn-lg" disabled={!canStart} onClick={start}>
          {mode === 'oral' ? 'Начать: 15 секунд на подготовку' : 'Начать писать'}
        </button>
        <p className="muted small">
          {mode === 'oral'
            ? 'Голос не записывается. После ответа вы сами оцените его по рубрике.'
            : 'Заметки скрыты, пока вы пишете. Текст сохраняется автоматически.'}
        </p>
      </section>
    </div>
  );
}

/* ---------------- Сессия ---------------- */

function Session({
  active,
  update,
  onCancel,
  onSaved,
}: {
  active: Active;
  update: (p: Partial<Active>) => void;
  onCancel: () => void;
  onSaved: (moved: number, score: string) => void;
}) {
  const now = useNow();
  const concepts = useLiveQuery(
    () => db.concepts.bulkGet(active.conceptIds).then((cs) => cs.filter((c): c is Concept => !!c)),
    [active.conceptIds.join(',')],
  );
  const [saving, setSaving] = useState(false);
  const elapsed = (now - active.phaseStartedAt) / 1000;

  // Подготовка закончилась — сразу к ответу.
  useEffect(() => {
    if (active.phase === 'prep' && elapsed >= active.prepSeconds) {
      update({ phase: 'speak', phaseStartedAt: active.phaseStartedAt + active.prepSeconds * 1000 });
    }
  }, [active.phase, elapsed]);

  // Короткая вибрация, когда время вышло (где поддерживается).
  const timeUp = active.targetSeconds !== null && elapsed >= active.targetSeconds;
  const timed = active.phase === 'speak' || active.phase === 'write';
  useEffect(() => {
    if (timed && timeUp) navigator.vibrate?.(200);
  }, [timed, timeUp]);

  async function save() {
    setSaving(true);
    try {
      const isWritten = active.mode === 'written';
      const text = isWritten ? active.content : '';
      const { movedEarlier } = await savePracticeSession({
        id: newId(),
        mode: active.mode,
        started_at: active.startedAt,
        completed_at: new Date().toISOString(),
        concept_ids: active.conceptIds,
        prompt: active.prompt,
        preparation_seconds: active.prepSeconds,
        target_seconds: active.targetSeconds,
        actual_seconds: Math.round(active.actualSeconds),
        word_target: active.wordTarget,
        word_count: isWritten ? countWords(text) : null,
        self_ratings: active.ratings,
        reflection_note: active.reflection.trim(),
        content: text,
        corrected_content: isWritten ? active.corrected : '',
        weak_concept_ids: active.weak,
      });
      const r = ratingSum({ ...active.ratings });
      onSaved(movedEarlier, r.max ? `${r.sum} из ${r.max}` : '');
    } catch (e) {
      toast(`Не сохранено: ${errorText(e)}`, { kind: 'error' });
    } finally {
      setSaving(false);
    }
  }

  const header = (
    <header className="review-top">
      <button className="link-back" onClick={onCancel}>
        ✕ Прервать
      </button>
      <span className="muted small">{active.mode === 'oral' ? 'Устная практика' : 'Письменная практика'}</span>
    </header>
  );

  const promptCard = (
    <section className="card prompt-card">
      <p className="eyebrow">{active.conceptIds.length ? 'Задание' : 'Своя тема'}</p>
      <p className="practice-prompt">{active.prompt}</p>
    </section>
  );

  /* ----- Устно: подготовка ----- */
  if (active.phase === 'prep') {
    return (
      <div className="stack review">
        {header}
        {promptCard}
        <section className="card stack-sm">
          <p className="label">План ответа</p>
          <ol className="plan">
            {ORAL_PLAN.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        </section>
        <div className="timer-block">
          <p className="timer-caption">Подготовка</p>
          <p className="timer">{formatClock(active.prepSeconds - elapsed + 0.999)}</p>
          <button className="btn btn-primary btn-lg" onClick={() => update({ phase: 'speak', phaseStartedAt: Date.now() })}>
            Готов — начать говорить
          </button>
        </div>
      </div>
    );
  }

  /* ----- Устно: ответ ----- */
  if (active.phase === 'speak') {
    const remaining = active.targetSeconds !== null ? active.targetSeconds - elapsed : null;
    return (
      <div className="stack review">
        {header}
        {promptCard}
        <p className="plan-inline muted">{ORAL_PLAN.join(' → ')}</p>
        <div className={`timer-block ${timeUp ? 'timer-over' : ''}`}>
          <p className="timer-caption">{remaining === null ? 'Говорите' : timeUp ? 'Время вышло — заканчивайте мысль' : 'Осталось'}</p>
          <p className="timer" aria-live="off">
            {remaining === null ? formatClock(elapsed) : timeUp ? `+${formatClock(-remaining)}` : formatClock(remaining + 0.999)}
          </p>
          <button
            className="btn btn-primary btn-lg"
            onClick={() => update({ phase: 'rate', actualSeconds: elapsed, phaseStartedAt: Date.now() })}
          >
            Закончил
          </button>
        </div>
      </div>
    );
  }

  /* ----- Письменно: текст ----- */
  if (active.phase === 'write') {
    const words = countWords(active.content);
    const remaining = active.targetSeconds !== null ? active.targetSeconds - elapsed : null;
    return (
      <div className="stack review">
        {header}
        {promptCard}
        <div className="write-bar">
          <span className={timeUp ? 'warn' : ''}>
            {remaining === null ? formatClock(elapsed) : timeUp ? 'Время вышло' : `Осталось ${formatClock(remaining + 0.999)}`}
          </span>
          <span className={active.wordTarget && words >= active.wordTarget ? 'ok' : ''}>
            {words}
            {active.wordTarget ? ` / ${active.wordTarget}` : ''} слов
          </span>
        </div>
        <AutoTextarea
          className="writer"
          value={active.content}
          onChange={(e) => update({ content: e.target.value })}
          placeholder="Пишите по памяти. Заметки откроются на этапе сверки."
          aria-label="Текст по памяти"
          autoFocus
        />
        <button
          className="btn btn-primary btn-lg"
          disabled={!active.content.trim()}
          onClick={() =>
            update({ phase: 'check', actualSeconds: elapsed, corrected: active.content, phaseStartedAt: Date.now() })
          }
        >
          Перейти к сверке
        </button>
      </div>
    );
  }

  /* ----- Оценка (устно) и сверка (письменно) ----- */
  const isWritten = active.phase === 'check';
  return (
    <div className="stack review">
      {header}
      <section className="card stack-sm">
        <p className="eyebrow">{isWritten ? 'Сверка' : 'Оценка ответа'}</p>
        <p className="muted">
          {isWritten
            ? `Написано ${countWords(active.content)} слов за ${formatClock(active.actualSeconds)}. Теперь откройте заметки и найдите ошибки и пропуски.`
            : `Вы говорили ${formatClock(active.actualSeconds)}${active.targetSeconds ? ` из ${formatClock(active.targetSeconds)}` : ''}. Сверьтесь с карточкой и оцените честно.`}
        </p>
      </section>

      {concepts?.map((c) => (
        <details key={c.id} className="card" open={isWritten || concepts.length === 1}>
          <summary className="concept-summary">
            <strong>{c.term}</strong>
          </summary>
          <div className="stack-sm" style={{ marginTop: 12 }}>
            <ConceptMaterials concept={c} />
            <label className="check weak-toggle">
              <input
                type="checkbox"
                checked={active.weak.includes(c.id)}
                onChange={(e) =>
                  update({ weak: e.target.checked ? [...active.weak, c.id] : active.weak.filter((x) => x !== c.id) })
                }
              />
              <span>Была ошибка или пропуск — вернуть в повторение завтра</span>
            </label>
          </div>
        </details>
      ))}

      {isWritten && (
        <section className="card stack-sm">
          <label className="field">
            <span className="label">Исправленная версия</span>
            <AutoTextarea rows={8} value={active.corrected} onChange={(e) => update({ corrected: e.target.value })} />
          </label>
          <details>
            <summary>Исходный текст</summary>
            <p className="block-text" style={{ marginTop: 8 }}>
              {active.content}
            </p>
          </details>
        </section>
      )}

      <section className="card stack-sm">
        <p className="label">Самооценка</p>
        <Rubric value={active.ratings} onChange={(ratings) => update({ ratings })} />
        <label className="field">
          <span className="label">Что получилось и что подтянуть (необязательно)</span>
          <AutoTextarea rows={2} value={active.reflection} onChange={(e) => update({ reflection: e.target.value })} />
        </label>
      </section>

      <button className="btn btn-primary btn-lg" disabled={saving} onClick={save}>
        {saving ? 'Сохраняю…' : 'Сохранить'}
      </button>
    </div>
  );
}
