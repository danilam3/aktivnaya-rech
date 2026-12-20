import { describe, expect, it } from 'vitest';
import { initialState, previewIntervals, recallProbability, schedule, upgradeState } from './scheduler';
import type { Rating, ReviewState } from './types';
import { addDays, today, describeDue, pluralDays } from './dates';

const R = 0.9;
const NOW = '2026-12-19T12:00:00.000Z';
const D = '2026-12-19';

describe('даты', () => {
  it('до 4 утра ещё вчерашний учебный день', () => {
    expect(today(new Date(2026, 11, 20, 3, 30), 4)).toBe('2026-12-19');
    expect(today(new Date(2026, 11, 20, 4, 1), 4)).toBe('2026-12-20');
  });
  it('addDays переходит через месяц и год', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30'); // через переход на летнее время
  });
  it('описание сроков по-русски', () => {
    expect(describeDue('2026-12-19', D)).toBe('сегодня');
    expect(describeDue('2026-12-20', D)).toBe('завтра');
    expect(describeDue('2026-12-17', D)).toBe('просрочено на 2 дня');
    expect(pluralDays(1)).toBe('1 день');
    expect(pluralDays(11)).toBe('11 дней');
    expect(pluralDays(22)).toBe('22 дня');
  });
});

describe('планировщик', () => {
  /** Отвечает точно в срок и возвращает состояния и интервалы. */
  const run = (ratings: Rating[], retention = R) => {
    let state: ReviewState = initialState('c', D);
    const intervals: number[] = [];
    const mastered: boolean[] = [];
    for (const r of ratings) {
      const res = schedule(state, r, state.due_date, retention, NOW);
      intervals.push(res.intervalDays);
      mastered.push(res.mastered);
      state = res.state;
    }
    return { state, intervals, mastered };
  };

  it('новая карточка — первое повторение завтра', () => {
    const s = initialState('c', D);
    expect(s.due_date).toBe('2026-12-20');
    expect(s.stability).toBeNull();
  });

  it('серия «Вспомнил» растягивает интервалы, но не дольше года', () => {
    const { intervals, state } = run(['good', 'good', 'good', 'good', 'good', 'good']);
    for (let i = 1; i < 4; i++) expect(intervals[i]).toBeGreaterThan(intervals[i - 1]);
    expect(Math.max(...intervals)).toBeLessThanOrEqual(365);
    expect(state.successful_reviews).toBe(6);
  });

  it('любая оценка даёт минимум один день — внутри дня карточка не возвращается', () => {
    for (const r of ['again', 'hard', 'good', 'easy'] as const) {
      expect(schedule(initialState('c', D), r, D, R, NOW).intervalDays).toBeGreaterThanOrEqual(1);
    }
  });

  it('чем легче вспомнил, тем позже следующий показ', () => {
    const { state } = run(['good', 'good']);
    const p = previewIntervals(state, state.due_date, R);
    expect(p.again).toBeLessThan(p.hard);
    expect(p.hard).toBeLessThan(p.good);
    expect(p.good).toBeLessThan(p.easy);
  });

  it('превью на кнопках совпадает с назначенным сроком', () => {
    const { state } = run(['good', 'hard']);
    const p = previewIntervals(state, state.due_date, R);
    for (const r of ['again', 'hard', 'good', 'easy'] as const) {
      expect(schedule(state, r, state.due_date, R, NOW).intervalDays).toBe(p[r]);
    }
  });

  it('«Не вспомнил» возвращает скоро, считает срыв и снижает устойчивость', () => {
    const { state } = run(['good', 'good', 'good']);
    const r = schedule(state, 'again', state.due_date, R, NOW);
    expect(r.intervalDays).toBeLessThanOrEqual(7);
    expect(r.state.lapse_count).toBe(1);
    expect(r.state.stability!).toBeLessThan(state.stability!);
    expect(r.mastered).toBe(false);
  });

  it('«Закреплено» — только успех после перерыва от 30 дней', () => {
    const base: ReviewState = { ...initialState('c', D), stability: 40, difficulty: 5, last_review_day: addDays(D, -30) };
    expect(schedule(base, 'good', D, R, NOW).mastered).toBe(true);
    expect(schedule(base, 'hard', D, R, NOW).mastered).toBe(false);
    expect(schedule({ ...base, last_review_day: addDays(D, -29) }, 'good', D, R, NOW).mastered).toBe(false);
    expect(run(['easy']).mastered).toEqual([false]);
  });

  it('просроченная карточка считается от фактической даты ответа', () => {
    const r = schedule(initialState('c', '2026-12-01'), 'good', D, R, NOW);
    expect(r.state.due_date).toBe(addDays(D, r.intervalDays));
    expect(r.state.last_review_day).toBe(D);
  });

  it('выше целевая удерживаемость — чаще повторения', () => {
    expect(run(['good', 'good'], 0.95).intervals[1]).toBeLessThan(run(['good', 'good'], 0.8).intervals[1]);
  });

  it('переведённые назад часы не ломают расчёт', () => {
    const { state } = run(['good', 'good']);
    const r = schedule(state, 'good', addDays(state.last_review_day!, -5), R, NOW);
    expect(Number.isFinite(r.state.stability!)).toBe(true);
    expect(r.state.last_review_day).toBe(state.last_review_day);
  });

  it('вероятность вспомнить: 100% в день ответа, около 90% в срок, для новой — неизвестна', () => {
    expect(recallProbability(initialState('c', D), D)).toBeNull();
    const { state } = run(['good', 'good']);
    expect(recallProbability(state, state.last_review_day!)).toBeCloseTo(1);
    expect(recallProbability(state, state.due_date)).toBeCloseTo(0.9, 1);
  });
});

describe('перевод старых карточек на FSRS', () => {
  const old = {
    concept_id: 'c', stage_index: 2, due_date: '2026-12-25', last_reviewed_at: '2026-12-18T12:00:00.000Z',
    last_rating: 'good' as const, successful_reviews: 2, lapse_count: 1,
  };
  const at = (day: string, rating: Rating) => ({ occurred_at: new Date(`${day}T12:00:00`).toISOString(), rating });

  it('переигрывает историю по порядку, срок и счётчики сохраняет', () => {
    const up = upgradeState(old, [at('2026-12-18', 'good'), at('2026-12-15', 'good')], 4);
    let s = initialState('c', '2026-12-14');
    s = schedule(s, 'good', '2026-12-15', R, NOW).state;
    s = schedule(s, 'good', '2026-12-18', R, NOW).state;
    expect(up.stability).toBeCloseTo(s.stability!);
    expect(up.difficulty).toBeCloseTo(s.difficulty!);
    expect(up.last_review_day).toBe('2026-12-18');
    expect(up).toMatchObject({ due_date: '2026-12-25', successful_reviews: 2, lapse_count: 1 });
    expect(up).not.toHaveProperty('stage_index');
  });

  it('карточка без ответов остаётся новой', () => {
    const up = upgradeState({ ...old, last_reviewed_at: null, last_rating: null }, [], 4);
    expect(up.stability).toBeNull();
    expect(up.last_review_day).toBeNull();
  });

  it('если история потеряна, берётся последняя оценка', () => {
    expect(upgradeState(old, [], 4).stability).toBeGreaterThan(0);
  });
});
