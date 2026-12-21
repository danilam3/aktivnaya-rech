import { db } from './db';
import { upgradeConcept, upgradeSettings, upgradeStates } from './migrate';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type Concept,
  type PracticeSession,
  type ReviewAttempt,
  type ReviewState,
} from '../domain/types';

export const BACKUP_APP_ID = 'aktivnaya-rech';
export const BACKUP_VERSION = 4;

export interface Backup {
  app: typeof BACKUP_APP_ID;
  schema_version: number;
  exported_at: string;
  concepts: Concept[];
  review_states: ReviewState[];
  attempts: ReviewAttempt[];
  /** Появилось в версии 2; в копиях версии 1 отсутствует. */
  practice_sessions?: PracticeSession[];
  settings: AppSettings | null;
}

export async function exportAll(): Promise<Backup> {
  return db.transaction('r', [db.concepts, db.reviewStates, db.attempts, db.practiceSessions, db.settings], async () => ({
    app: BACKUP_APP_ID,
    schema_version: BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    concepts: await db.concepts.toArray(),
    review_states: await db.reviewStates.toArray(),
    attempts: await db.attempts.toArray(),
    practice_sessions: await db.practiceSessions.toArray(),
    settings: (await db.settings.get('settings')) ?? null,
  }));
}

/** Проверяет формат файла. Возвращает текст ошибки или null. */
export function validateBackup(data: unknown): string | null {
  if (!data || typeof data !== 'object') return 'Файл не похож на резервную копию: ожидался JSON-объект.';
  const b = data as Partial<Backup>;
  if (b.app !== BACKUP_APP_ID) return 'Это не резервная копия «Активной речи».';
  if (typeof b.schema_version !== 'number' || b.schema_version > BACKUP_VERSION)
    return 'Копия создана более новой версией приложения. Обновите приложение.';
  for (const key of ['concepts', 'review_states', 'attempts'] as const) {
    if (!Array.isArray(b[key])) return `В копии нет раздела «${key}».`;
  }
  if (b.practice_sessions !== undefined && !Array.isArray(b.practice_sessions)) return 'Раздел practice_sessions повреждён.';
  const bad = b.concepts!.find((c) => typeof c?.id !== 'string' || typeof c?.term !== 'string');
  if (bad) return 'В копии есть повреждённые карточки (нет id или термина).';
  return null;
}

/** Полная замена данных на данные из копии — в одной транзакции. */
export async function importReplace(b: Backup): Promise<void> {
  const settings = b.settings ? upgradeSettings(b.settings) : null;
  // Копии версий 1–2 сделаны до FSRS: память восстанавливаем по истории ответов.
  const states =
    b.schema_version < 3
      ? upgradeStates(b.review_states, b.attempts, (settings ?? DEFAULT_SETTINGS).day_boundary_hour)
      : b.review_states;
  await db.transaction('rw', [db.concepts, db.reviewStates, db.attempts, db.practiceSessions, db.settings], async () => {
    await Promise.all([db.concepts.clear(), db.reviewStates.clear(), db.attempts.clear(), db.practiceSessions.clear()]);
    await db.concepts.bulkPut(b.concepts.map(upgradeConcept));
    await db.reviewStates.bulkPut(states);
    await db.attempts.bulkPut(b.attempts);
    await db.practiceSessions.bulkPut(b.practice_sessions ?? []);
    if (settings) await db.settings.put(settings);
  });
}

export function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
