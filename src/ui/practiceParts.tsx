import { useEffect, useState } from 'react';
import { PRACTICE_RATING_LABELS, type Concept, type PracticeRatings, type Score } from '../domain/types';

export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function Rubric({ value, onChange }: { value: PracticeRatings; onChange: (v: PracticeRatings) => void }) {
  return (
    <div className="rubric">
      {(Object.keys(PRACTICE_RATING_LABELS) as (keyof PracticeRatings)[]).map((key) => {
        const { title, hint } = PRACTICE_RATING_LABELS[key];
        return (
          <div key={key} className="rubric-row" role="group" aria-label={title}>
            <div>
              <p className="rubric-title">{title}</p>
              <p className="muted small">{hint}</p>
            </div>
            <div className="segmented">
              {([0, 1, 2] as Score[]).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={value[key] === n}
                  className={value[key] === n ? 'on' : ''}
                  onClick={() => onChange({ ...value, [key]: value[key] === n ? null : n })}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <p className="muted small">0 — не получилось, 1 — частично, 2 — хорошо. Повторное нажатие снимает оценку.</p>
    </div>
  );
}

export function ConceptMaterials({ concept }: { concept: Concept }) {
  const rows: [string, string][] = [
    ['Своими словами', concept.own_explanation],
    ['Пример', concept.example],
    ['Отличие от похожего', [concept.contrast_concept && `${concept.contrast_concept}.`, concept.contrast_note].filter(Boolean).join(' ')],
    ['Употребление', concept.usage_patterns],
    ['Справка', concept.source_definition],
  ];
  return (
    <div className="stack-sm">
      {rows
        .filter(([, t]) => t.trim())
        .map(([title, text]) => (
          <div key={title} className="block">
            <p className="block-title">{title}</p>
            <p className="block-text">{text}</p>
          </div>
        ))}
    </div>
  );
}

export function Segmented<T extends string | number | null>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="segmented segmented-wide" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            className={value === o.value ? 'on' : ''}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
