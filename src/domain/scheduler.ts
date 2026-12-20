import { createEmptyCard, fsrs, Rating as Grade, State, type Card, type Grade as FsrsGrade } from 'ts-fsrs';
import { addDays, daysBetween, today as dayOf } from './dates';
import type { LocalDate, Rating, ReviewAttempt, ReviewState } from './types';

/**
 * Планировщик повторений FSRS — чистые функции без доступа к БД и часам.
 *
 * Для каждой карточки хранятся устойчивость памяти (stability, дни) и трудность (difficulty, 1–10).
 * Следующий срок — день, когда вероятность вспомнить опустится до целевой удерживаемости.
 * Учебная единица — день: первое повторение всегда завтра, внутри дня карточка не возвращается.
 */

export const DEFAULT_RETENTION = 0.9;
/** Дольше года без проверки не оставляем, даже если модель уверена в памяти. */
export const MAX_INTERVAL_DAYS = 365;
/** «Закреплено» — вспомнил после перерыва не короче этого числа дней. */
export const MASTERED_AFTER_DAYS = 30;

const GRADES: Record<Rating, FsrsGrade> = {
  again: Grade.Again,
  hard: Grade.Hard,
  good: Grade.Good,
  easy: Grade.Easy,
};

const engine = (retention: number) =>
  fsrs({
    request_retention: retention,
    maximum_interval: MAX_INTERVAL_DAYS,
    enable_fuzz: false, // без случайности: превью на кнопках совпадает с результатом
    enable_short_term: false, // без минутных шагов: минимум — завтра
  });

/** Учебный день как момент времени: полдень UTC, чтобы часовой пояс не сдвигал разницу в днях. */
const toDate = (d: LocalDate) => new Date(`${d}T12:00:00Z`);

type Memory = Pick<ReviewState, 'stability' | 'difficulty' | 'last_review_day'>;
const NEW_MEMORY: Memory = { stability: null, difficulty: null, last_review_day: null };

function toCard(m: Memory, today: LocalDate): Card {
  const empty = createEmptyCard(toDate(today));
  if (m.stability === null || m.difficulty === null || m.last_review_day === null) return empty;
  return {
    ...empty,
    stability: m.stability,
    difficulty: m.difficulty,
    state: State.Review,
    reps: 1,
    last_review: toDate(m.last_review_day),
  };
}

function review(m: Memory, rating: Rating, today: LocalDate, retention: number) {
  // Часы устройства могли перевести назад — день ответа не раньше прошлого ответа.
  const day = m.last_review_day && m.last_review_day > today ? m.last_review_day : today;
  const { card } = engine(retention).next(toCard(m, day), toDate(day), GRADES[rating]);
  const memory: Memory = { stability: card.stability, difficulty: card.difficulty, last_review_day: day };
  // Библиотека разводит «Вспомнил» и «Легко» на день и может превысить предел — ограничиваем сами.
  return { memory, intervalDays: Math.min(MAX_INTERVAL_DAYS, Math.max(1, card.scheduled_days)) };
}

/** Начальное состояние, когда черновик отправлен в повторение. */
export function initialState(conceptId: string, today: LocalDate): ReviewState {
  return {
    concept_id: conceptId,
    ...NEW_MEMORY,
    due_date: addDays(today, 1),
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
  retention: number,
  nowIso: string,
): ScheduleResult {
  const { memory, intervalDays } = review(prev, rating, today, retention);
  const success = rating === 'good' || rating === 'easy';
  const pause = prev.last_review_day === null ? 0 : daysBetween(prev.last_review_day, today);

  return {
    state: {
      ...prev,
      ...memory,
      due_date: addDays(today, intervalDays),
      last_reviewed_at: nowIso,
      last_rating: rating,
      successful_reviews: prev.successful_reviews + (success ? 1 : 0),
      lapse_count: prev.lapse_count + (rating === 'again' ? 1 : 0),
    },
    mastered: success && pause >= MASTERED_AFTER_DAYS,
    intervalDays,
  };
}

/** Превью: через сколько дней будет следующий показ при каждой оценке. */
export function previewIntervals(prev: ReviewState, today: LocalDate, retention: number): Record<Rating, number> {
  const r = (rating: Rating) => review(prev, rating, today, retention).intervalDays;
  return { again: r('again'), hard: r('hard'), good: r('good'), easy: r('easy') };
}

/** Вероятность вспомнить сегодня, 0–1; null — карточку ещё ни разу не повторяли. */
export function recallProbability(m: Memory, today: LocalDate): number | null {
  if (m.stability === null || m.last_review_day === null) return null;
  return engine(DEFAULT_RETENTION).forgetting_curve(Math.max(0, daysBetween(m.last_review_day, today)), m.stability);
}

/** Состояние карточки до FSRS (схема 2): шаг лестницы вместо устойчивости и трудности. */
export type LegacyReviewState = Omit<ReviewState, keyof Memory> & { stage_index?: number };

/**
 * Перевод карточки на FSRS: память восстанавливается переигрыванием истории ответов.
 * Уже назначенный срок, счётчики и последняя оценка не меняются.
 */
export function upgradeState(
  old: LegacyReviewState | ReviewState,
  attempts: Pick<ReviewAttempt, 'occurred_at' | 'rating'>[],
  dayBoundaryHour: number,
): ReviewState {
  const { stage_index: _stage, ...rest } = old as LegacyReviewState;
  const history = [...attempts].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  // История могла потеряться, а последняя оценка — сохраниться в состоянии.
  if (!history.length && old.last_reviewed_at && old.last_rating)
    history.push({ occurred_at: old.last_reviewed_at, rating: old.last_rating });

  let memory = NEW_MEMORY;
  for (const a of history) {
    memory = review(memory, a.rating, dayOf(new Date(a.occurred_at), dayBoundaryHour), DEFAULT_RETENTION).memory;
  }
  return { ...rest, ...memory };
}
