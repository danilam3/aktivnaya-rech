import { addDays, today as dayOf } from './dates';
import { recallProbability } from './scheduler';
import type { Concept, LocalDate, PracticeSession, Rating, ReviewAttempt, ReviewState } from './types';

export interface PeriodStats {
  reviews: number;
  /** Доля «Вспомнил» + «Легко» среди всех оценок, 0–1; null если оценок не было. */
  successRate: number | null;
  ratings: Record<Rating, number>;
  /** Медиана секунд до раскрытия ответа; null если не измерялось. */
  medianResponseSec: number | null;
  oral: number;
  written: number;
  /** Дней с любой активностью. */
  activeDays: number;
}

export interface DayActivity {
  date: LocalDate;
  reviews: number;
  success: number;
  practice: number;
}

export interface WeakConcept {
  concept: Concept;
  lapses: number;
  recentFails: number;
  weakInPractice: number;
}

export interface Stats {
  week: PeriodStats;
  month: PeriodStats;
  days: DayActivity[];
  weak: WeakConcept[];
  /** Сколько закреплённых проходили проверку через ≥7/14/30 дней с успехом. */
  retained: { d7: number; d14: number; d30: number };
  /** Оценка FSRS: средняя вероятность вспомнить сегодня понятия в работе; null — ещё нечего оценивать. */
  recallNow: number | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function computeStats(input: {
  attempts: ReviewAttempt[];
  sessions: PracticeSession[];
  concepts: Concept[];
  states: ReviewState[];
  today: LocalDate;
  dayBoundaryHour: number;
  dayCount?: number;
}): Stats {
  const { attempts, sessions, concepts, states, today, dayBoundaryHour } = input;
  const dayCount = input.dayCount ?? 14;
  const day = (iso: string) => dayOf(new Date(iso), dayBoundaryHour);

  const period = (days: number): PeriodStats => {
    const from = addDays(today, -(days - 1));
    const a = attempts.filter((x) => day(x.occurred_at) >= from);
    const s = sessions.filter((x) => day(x.completed_at) >= from);
    const ratings: Record<Rating, number> = { again: 0, hard: 0, good: 0, easy: 0 };
    a.forEach((x) => ratings[x.rating]++);
    const ok = ratings.good + ratings.easy;
    const times = a.map((x) => x.response_seconds).filter((t): t is number => typeof t === 'number' && t > 0);
    const active = new Set([...a.map((x) => day(x.occurred_at)), ...s.map((x) => day(x.completed_at))]);
    return {
      reviews: a.length,
      successRate: a.length ? ok / a.length : null,
      ratings,
      medianResponseSec: median(times),
      oral: s.filter((x) => x.mode === 'oral').length,
      written: s.filter((x) => x.mode === 'written').length,
      activeDays: active.size,
    };
  };

  const days: DayActivity[] = [];
  for (let i = dayCount - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    const a = attempts.filter((x) => day(x.occurred_at) === d);
    days.push({
      date: d,
      reviews: a.length,
      success: a.filter((x) => x.rating === 'good' || x.rating === 'easy').length,
      practice: sessions.filter((x) => day(x.completed_at) === d).length,
    });
  }

  const byId = new Map(concepts.map((c) => [c.id, c]));
  const monthAgo = addDays(today, -29);
  const weakMap = new Map<string, WeakConcept>();
  const bump = (id: string, f: (w: WeakConcept) => void) => {
    const c = byId.get(id);
    if (!c || c.status === 'archived') return;
    const w = weakMap.get(id) ?? { concept: c, lapses: 0, recentFails: 0, weakInPractice: 0 };
    f(w);
    weakMap.set(id, w);
  };
  for (const a of attempts) {
    if (a.rating === 'again') bump(a.concept_id, (w) => w.lapses++);
    if ((a.rating === 'again' || a.rating === 'hard') && day(a.occurred_at) >= monthAgo)
      bump(a.concept_id, (w) => w.recentFails++);
  }
  for (const s of sessions) for (const id of s.weak_concept_ids) bump(id, (w) => w.weakInPractice++);
  const weak = [...weakMap.values()]
    .map((w) => ({ w, score: w.recentFails * 2 + w.lapses + w.weakInPractice * 2 }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.w);

  // Успешное воспроизведение после паузы ≥N дней с предыдущей попытки (или с создания).
  const retained = { d7: new Set<string>(), d14: new Set<string>(), d30: new Set<string>() };
  const sorted = [...attempts].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const lastSeen = new Map<string, string>();
  for (const a of sorted) {
    const prev = lastSeen.get(a.concept_id) ?? byId.get(a.concept_id)?.created_at;
    if (prev && (a.rating === 'good' || a.rating === 'easy')) {
      const gap = (new Date(a.occurred_at).getTime() - new Date(prev).getTime()) / 86_400_000;
      if (gap >= 6.5) retained.d7.add(a.concept_id);
      if (gap >= 13.5) retained.d14.add(a.concept_id);
      if (gap >= 29.5) retained.d30.add(a.concept_id);
    }
    lastSeen.set(a.concept_id, a.occurred_at);
  }

  const chances = states
    .filter((s) => ['learning', 'mastered'].includes(byId.get(s.concept_id)?.status ?? ''))
    .map((s) => recallProbability(s, today))
    .filter((p): p is number => p !== null);

  return {
    week: period(7),
    month: period(30),
    days,
    weak,
    retained: { d7: retained.d7.size, d14: retained.d14.size, d30: retained.d30.size },
    recallNow: chances.length ? chances.reduce((a, b) => a + b, 0) / chances.length : null,
  };
}

export function countWords(text: string): number {
  const m = text.trim().match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu);
  return m ? m.length : 0;
}

export function ratingSum(r: { [k: string]: number | null }): { sum: number; max: number } {
  const vals = Object.values(r).filter((v): v is number => v !== null);
  return { sum: vals.reduce((a, b) => a + b, 0), max: vals.length * 2 };
}
