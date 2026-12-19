/** Локальная дата в формате YYYY-MM-DD (без времени и часового пояса). */
export type LocalDate = string;

export type ConceptStatus = 'draft' | 'learning' | 'mastered' | 'snoozed' | 'archived';

export interface Concept {
  id: string;
  term: string;
  context_note: string;
  source_definition: string;
  source_reference: string;
  own_explanation: string;
  example: string;
  contrast_concept: string;
  contrast_note: string;
  usage_patterns: string;
  tags: string[];
  status: ConceptStatus;
  created_at: string; // ISO 8601 UTC
  updated_at: string;
  archived_at: string | null;
}

export type Rating = 'again' | 'hard' | 'good' | 'easy';

export interface ReviewState {
  concept_id: string;
  /** Индекс шага в лестнице интервалов, интервал которого привёл к текущему сроку. */
  stage_index: number;
  due_date: LocalDate;
  last_reviewed_at: string | null;
  last_rating: Rating | null;
  successful_reviews: number;
  lapse_count: number;
}

export type PromptType = 'explain' | 'example' | 'contrast' | 'use';

export interface ReviewAttempt {
  id: string;
  concept_id: string;
  occurred_at: string;
  prompt_type: PromptType;
  rating: Rating;
  response_note: string;
  next_due_date: LocalDate;
}

export interface AppSettings {
  id: 'settings';
  interval_days: number[];
  daily_new_limit: number;
  daily_review_limit: number;
  /** Час (0–23), с которого начинается новый учебный день. */
  day_boundary_hour: number;
  last_export_at: string | null;
  schema_version: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'settings',
  interval_days: [1, 3, 7, 14, 30],
  daily_new_limit: 10,
  daily_review_limit: 30,
  day_boundary_hour: 4,
  last_export_at: null,
  schema_version: 1,
};

export const STATUS_LABELS: Record<ConceptStatus, string> = {
  draft: 'Черновик',
  learning: 'Изучается',
  mastered: 'Закреплено',
  snoozed: 'Отложено',
  archived: 'Архив',
};

export const RATING_LABELS: Record<Rating, string> = {
  again: 'Не вспомнил',
  hard: 'С трудом',
  good: 'Вспомнил',
  easy: 'Легко',
};
