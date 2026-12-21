import { describe, expect, it } from 'vitest';
import { initialState } from './scheduler';
import { computeStats, countWords, ratingSum } from './stats';
import type { Concept, PracticeSession, ReviewAttempt } from './types';

const T = '2026-12-19';
const at = (d: string, h = 12) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).toISOString();
const concept = (id: string, created = '2026-11-01'): Concept => ({
  id, kind: 'concept', source_sentence: '', contrast_concept_id: null, personal_examples: [], term: id, context_note: '', source_definition: '', source_reference: '', own_explanation: 'x', example: '',
  contrast_concept: '', contrast_note: '', usage_patterns: '', tags: [], status: 'learning',
  created_at: at(created), updated_at: at(created), archived_at: null,
});
const attempt = (cid: string, d: string, rating: ReviewAttempt['rating'], sec?: number): ReviewAttempt => ({
  id: `${cid}-${d}-${rating}`, concept_id: cid, occurred_at: at(d), prompt_type: 'explain', rating,
  response_note: '', next_due_date: d, response_seconds: sec ?? null,
});
const session = (mode: PracticeSession['mode'], d: string, weak: string[] = []): PracticeSession => ({
  id: `${mode}-${d}`, mode, started_at: at(d), completed_at: at(d), concept_ids: [], prompt: '', preparation_seconds: 0,
  target_seconds: 60, actual_seconds: 60, word_target: null, word_count: null,
  self_ratings: { coherence: 2, accuracy: 1, clarity: null, usage: null }, reflection_note: '', content: '',
  corrected_content: '', weak_concept_ids: weak,
});

describe('статистика', () => {
  const concepts = [concept('a'), concept('b')];
  const attempts = [
    attempt('a', '2026-12-18', 'good', 4),
    attempt('a', '2026-12-19', 'again', 10),
    attempt('b', '2026-12-17', 'easy', 2),
    attempt('b', '2026-12-01', 'good'), // вне недели, но в месяце
  ];
  const sessions = [session('oral', '2026-12-19'), session('written', '2026-12-15', ['b'])];
  const s = computeStats({ attempts, sessions, concepts, states: [], today: T, dayBoundaryHour: 4 });

  it('успешность и скорость за неделю отдельно от количества', () => {
    expect(s.week.reviews).toBe(3);
    expect(s.week.successRate).toBeCloseTo(2 / 3);
    expect(s.week.medianResponseSec).toBe(4);
    expect(s.week.oral).toBe(1);
    expect(s.week.written).toBe(1);
    expect(s.month.reviews).toBe(4);
  });

  it('по дням — 14 записей, последняя сегодняшняя', () => {
    expect(s.days).toHaveLength(14);
    expect(s.days.at(-1)).toEqual({ date: T, reviews: 1, success: 0, practice: 1 });
  });

  it('слабые места учитывают срывы и ошибки в практике', () => {
    expect(s.weak.map((w) => w.concept.id).sort()).toEqual(['a', 'b']);
  });

  it('удержание через 7/14/30 дней', () => {
    // a: создано 1 ноября, первый успех 18 декабря — через 47 дней.
    // b: создано 1 ноября, успех 1 декабря (30 дней) и 17 декабря (16 дней).
    expect(s.retained.d30).toBe(2);
    expect(s.retained.d14).toBe(2);
  });

  it('вероятность вспомнить сейчас — среднее по уже повторявшимся', () => {
    expect(s.recallNow).toBeNull();
    const fresh = initialState('b', T);
    const seen = { ...initialState('a', T), stability: 10, difficulty: 5, last_review_day: '2026-12-09' };
    const r = computeStats({ attempts, sessions, concepts, states: [seen, fresh], today: T, dayBoundaryHour: 4 });
    expect(r.recallNow).toBeCloseTo(0.9, 2);
  });
});

describe('вспомогательные', () => {
  it('считает слова с дефисами и цифрами', () => {
    expect(countWords('Кросс-культурный обмен — это 2 вещи.')).toBe(5);
    expect(countWords('   ')).toBe(0);
  });
  it('сумма рубрики игнорирует «не оценивал»', () => {
    expect(ratingSum({ a: 2, b: 1, c: null })).toEqual({ sum: 3, max: 4 });
  });
});
