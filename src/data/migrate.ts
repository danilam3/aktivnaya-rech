import { upgradeState, type LegacyReviewState } from '../domain/scheduler';
import { DEFAULT_SETTINGS, type AppSettings, type Concept, type ReviewAttempt, type ReviewState } from '../domain/types';

/** Настройки схемы 2: лестница интервалов вместо целевой удерживаемости. */
export type LegacySettings = Partial<AppSettings> & { interval_days?: number[] };

export function upgradeSettings(old: LegacySettings): AppSettings {
  const { interval_days: _ladder, ...rest } = old;
  return { ...DEFAULT_SETTINGS, ...rest, id: 'settings', schema_version: DEFAULT_SETTINGS.schema_version };
}

/** Карточка до схемы 4: без типа, фразы из источника, ссылки на соседа и своих предложений. */
type NewFields = 'kind' | 'source_sentence' | 'contrast_concept_id' | 'personal_examples';
export type LegacyConcept = Omit<Concept, NewFields> & Partial<Pick<Concept, NewFields>>;

/** Схема 3 → 4: все прежние карточки становятся понятиями. Уже новую карточку не меняет. */
export function upgradeConcept(old: LegacyConcept): Concept {
  return { kind: 'concept', source_sentence: '', contrast_concept_id: null, personal_examples: [], ...old };
}

/** Схема 2 → 3: состояния планировщика переводятся на FSRS. Нужна и базе, и импорту старых копий. */
export function upgradeStates(
  states: (LegacyReviewState | ReviewState)[],
  attempts: ReviewAttempt[],
  dayBoundaryHour: number,
): ReviewState[] {
  const byConcept = new Map<string, ReviewAttempt[]>();
  for (const a of attempts) {
    const list = byConcept.get(a.concept_id);
    if (list) list.push(a);
    else byConcept.set(a.concept_id, [a]);
  }
  return states.map((s) => upgradeState(s, byConcept.get(s.concept_id) ?? [], dayBoundaryHour));
}
