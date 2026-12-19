import { describe, expect, it } from 'vitest';
import { initialState, schedule, intervalForStage } from './scheduler';
import { addDays, today, describeDue, pluralDays } from './dates';

const I = [1, 3, 7, 14, 30];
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
  it('новая карточка — первое повторение завтра', () => {
    expect(initialState('c', D, I).due_date).toBe('2026-12-20');
  });

  it('серия «Вспомнил» идёт по лестнице 3 → 7 → 14 → 30 и закрепляет после 30', () => {
    let s = initialState('c', D, I);
    const got: number[] = [];
    let mastered = false;
    for (let i = 0; i < 5; i++) {
      const r = schedule(s, 'good', D, I);
      got.push(r.intervalDays);
      mastered = r.mastered;
      s = r.state;
    }
    expect(got).toEqual([3, 7, 14, 30, 60]);
    expect(mastered).toBe(true);
    expect(s.successful_reviews).toBe(5);
  });

  it('«Не вспомнил» сбрасывает на начало и считает срыв', () => {
    const s = { ...initialState('c', D, I), stage_index: 3 };
    const r = schedule(s, 'again', D, I);
    expect(r.state.stage_index).toBe(0);
    expect(r.state.due_date).toBe('2026-12-20');
    expect(r.state.lapse_count).toBe(1);
    expect(r.mastered).toBe(false);
  });

  it('«С трудом» — завтра и на шаг назад, интервал не растёт', () => {
    const s = { ...initialState('c', D, I), stage_index: 2 };
    const r = schedule(s, 'hard', D, I);
    expect(r.intervalDays).toBe(1);
    expect(r.state.stage_index).toBe(1);
  });

  it('«Легко» прыгает на 2 шага, но не перескакивает 30-дневную проверку', () => {
    const s0 = initialState('c', D, I);
    expect(schedule(s0, 'easy', D, I).intervalDays).toBe(7);
    const s3 = { ...s0, stage_index: 3 };
    const r = schedule(s3, 'easy', D, I);
    expect(r.intervalDays).toBe(30);
    expect(r.mastered).toBe(false);
  });

  it('просроченная карточка считается от фактической даты ответа', () => {
    const s = { ...initialState('c', '2026-12-01', I) }; // срок был 2 декабря
    expect(schedule(s, 'good', D, I).state.due_date).toBe('2026-12-22');
  });

  it('после лестницы интервалы удваиваются', () => {
    expect(intervalForStage(5, I)).toBe(60);
    expect(intervalForStage(6, I)).toBe(120);
  });
});
