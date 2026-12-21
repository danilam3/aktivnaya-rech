/** Локальная дата в формате YYYY-MM-DD (без времени и часового пояса). */
export type LocalDate = string;

export type ConceptStatus = 'draft' | 'learning' | 'mastered' | 'snoozed' | 'archived';

/** Слово — учимся вспоминать и употреблять; понятие — объяснять и узнавать в примерах. */
export type ConceptKind = 'word' | 'concept';

export interface PersonalExample {
  text: string;
  created_at: string;
}

export interface Concept {
  id: string;
  kind: ConceptKind;
  term: string;
  context_note: string;
  /** Фраза, в которой слово встретилось, — материал для упражнения с пропуском. */
  source_sentence: string;
  source_definition: string;
  source_reference: string;
  own_explanation: string;
  example: string;
  contrast_concept: string;
  /** Карточка похожего понятия, если она есть в приложении. */
  contrast_concept_id: string | null;
  contrast_note: string;
  usage_patterns: string;
  /** Предложения, составленные в упражнении «Своё предложение». */
  personal_examples: PersonalExample[];
  tags: string[];
  status: ConceptStatus;
  created_at: string; // ISO 8601 UTC
  updated_at: string;
  archived_at: string | null;
}

export type Rating = 'again' | 'hard' | 'good' | 'easy';

export interface ReviewState {
  concept_id: string;
  /** FSRS: устойчивость памяти в днях; null — карточку ещё не повторяли. */
  stability: number | null;
  /** FSRS: трудность, 1–10; null — карточку ещё не повторяли. */
  difficulty: number | null;
  /** Учебный день последнего ответа (с учётом часа начала дня). */
  last_review_day: LocalDate | null;
  due_date: LocalDate;
  last_reviewed_at: string | null;
  last_rating: Rating | null;
  successful_reviews: number;
  lapse_count: number;
}

export type PromptType =
  | 'explain'
  | 'example'
  | 'contrast'
  | 'use'
  | 'recall' // смысл → слово
  | 'cloze' // пропуск во фразе из источника
  | 'sentence' // своё предложение
  | 'identify' // пример → понятие
  | 'choose'; // X или Y

export interface ReviewAttempt {
  id: string;
  concept_id: string;
  occurred_at: string;
  prompt_type: PromptType;
  rating: Rating;
  response_note: string;
  next_due_date: LocalDate;
  /** Секунды от показа вопроса до «Показать материалы» — скорость извлечения. */
  response_seconds?: number | null;
  /** Открывали ли первую букву до ответа. */
  used_hint?: boolean;
}

export type PracticeMode = 'oral' | 'written';

/** Оценка 0–2 или null — «не оценивал». */
export type Score = 0 | 1 | 2 | null;

export interface PracticeRatings {
  coherence: Score; // связность
  accuracy: Score; // точность
  clarity: Score; // ясность
  usage: Score; // употребление слов
}

export const PRACTICE_RATING_LABELS: Record<keyof PracticeRatings, { title: string; hint: string }> = {
  coherence: { title: 'Связность', hint: 'мысль шла по плану, без провалов' },
  accuracy: { title: 'Точность', hint: 'смысл понятий передан верно' },
  clarity: { title: 'Ясность', hint: 'понятно человеку без подготовки' },
  usage: { title: 'Употребление слов', hint: 'нужные термины прозвучали естественно' },
};

export interface PracticeSession {
  id: string;
  mode: PracticeMode;
  started_at: string;
  completed_at: string;
  concept_ids: string[];
  /** Тема или вопрос, на который отвечал пользователь. */
  prompt: string;
  preparation_seconds: number;
  target_seconds: number | null;
  actual_seconds: number;
  word_target: number | null;
  word_count: number | null;
  self_ratings: PracticeRatings;
  reflection_note: string;
  /** Текст письменной работы (для устной — пусто, аудио не храним). */
  content: string;
  corrected_content: string;
  /** Понятия, в которых при сверке нашлись ошибки или пропуски. */
  weak_concept_ids: string[];
}

export interface AppSettings {
  id: 'settings';
  /** Целевая удерживаемость FSRS, 0–1: какую долю ответов вы хотите вспоминать в срок. */
  target_retention: number;
  daily_new_limit: number;
  daily_review_limit: number;
  /** Час (0–23), с которого начинается новый учебный день. */
  day_boundary_hour: number;
  last_export_at: string | null;
  schema_version: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'settings',
  target_retention: 0.9,
  daily_new_limit: 10,
  daily_review_limit: 30,
  day_boundary_hour: 4,
  last_export_at: null,
  schema_version: 4,
};

export const KIND_LABELS: Record<ConceptKind, string> = {
  word: 'Слово',
  concept: 'Понятие',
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
