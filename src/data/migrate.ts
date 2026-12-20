import { upgradeState, type LegacyReviewState } from '../domain/scheduler';
import { DEFAULT_SETTINGS, type AppSettings, type ReviewAttempt, type ReviewState } from '../domain/types';

/** Настройки схемы 2: лестница интервалов вместо целевой удерживаемости. */
export type LegacySettings = Partial<AppSettings> & { interval_days?: number[] };

export function upgradeSettings(old: LegacySettings): AppSettings {
  const { interval_days: _ladder, ...rest } = old;
  return { ...DEFAULT_SETTINGS, ...rest, id: 'settings', schema_version: DEFAULT_SETTINGS.schema_version };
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
