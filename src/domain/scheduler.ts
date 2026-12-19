import { addDays } from './dates';
import type { LocalDate, Rating, ReviewState } from './types';

/**
 * Планировщик повторений — чистая функция без доступа к БД и часам.
 *
 * Лестница по умолчанию 1 → 3 → 7 → 14 → 30 дней. После последнего шага
 * интервал удваивается (60, 120, …), так что поддерживающие проверки продолжаются.
 * Успешная проверка на последнем шаге лестницы (30 дней) делает понятие «Закреплённым»;
 * неудача возвращает его в изучение.
 */

export function intervalForStage(stage: number, intervals: number[]): number {
  if (stage < intervals.length) return intervals[Math.max(0, stage)];
  const last = intervals[intervals.length - 1];
  return last * 2 ** (stage - intervals.length + 1);
}

/** Начальное состояние, когда черновик отправлен в повторение. */
export function initialState(conceptId: string, today: LocalDate, intervals: number[]): ReviewState {
  return {
    concept_id: conceptId,
    stage_index: 0,
    due_date: addDays(today, intervals[0]),
    last_reviewed_at: null,
    last_rating: null,
    successful_reviews: 0,
    lapse_count: 0,
  };
}

export interface ScheduleResult {
  state: ReviewState;
  /** Понятие прошло дальнюю проверку и считается закреплённым. */
  mastered: boolean;
  intervalDays: number;
}

export function schedule(
  prev: ReviewState,
  rating: Rating,
  today: LocalDate,
  intervals: number[],
  nowIso: string = new Date().toISOString(),
): ScheduleResult {
  const lastLadderStage = intervals.length - 1;
  const stage = prev.stage_index;
  let nextStage: number;
  let intervalDays: number;

  switch (rating) {
    case 'again':
      nextStage = 0;
      intervalDays = 1;
      break;
    case 'hard':
      nextStage = Math.max(0, stage - 1);
      intervalDays = 1;
      break;
    case 'good':
      nextStage = stage + 1;
      intervalDays = intervalForStage(nextStage, intervals);
      break;
    case 'easy':
      // +2 шага, но не перепрыгивая дальнюю (последнюю) проверку лестницы.
      nextStage = stage < lastLadderStage ? Math.min(stage + 2, lastLadderStage) : stage + 1;
      intervalDays = intervalForStage(nextStage, intervals);
      break;
  }

  const success = rating === 'good' || rating === 'easy';
  const mastered = success && stage >= lastLadderStage;

  return {
    state: {
      ...prev,
      stage_index: nextStage,
      due_date: addDays(today, intervalDays),
      last_reviewed_at: nowIso,
      last_rating: rating,
      successful_reviews: prev.successful_reviews + (success ? 1 : 0),
      lapse_count: prev.lapse_count + (rating === 'again' ? 1 : 0),
    },
    mastered,
    intervalDays,
  };
}

/** Превью: через сколько дней будет следующий показ при каждой оценке. */
export function previewIntervals(prev: ReviewState, today: LocalDate, intervals: number[]): Record<Rating, number> {
  const r = (rating: Rating) => schedule(prev, rating, today, intervals).intervalDays;
  return { again: r('again'), hard: r('hard'), good: r('good'), easy: r('easy') };
}
