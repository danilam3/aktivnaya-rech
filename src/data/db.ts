import Dexie, { type Table } from 'dexie';
import { upgradeConcept, upgradeSettings, upgradeStates } from './migrate';
import type { AppSettings, Concept, PracticeSession, ReviewAttempt, ReviewState } from '../domain/types';

export class AppDB extends Dexie {
  concepts!: Table<Concept, string>;
  reviewStates!: Table<ReviewState, string>;
  attempts!: Table<ReviewAttempt, string>;
  settings!: Table<AppSettings, string>;
  practiceSessions!: Table<PracticeSession, string>;

  constructor(name = 'aktivnaya-rech') {
    super(name);
    // При изменении схемы добавляйте новую версию с .upgrade(), а не правьте эту.
    this.version(1).stores({
      concepts: 'id, status, updated_at, created_at',
      reviewStates: 'concept_id, due_date',
      attempts: 'id, concept_id, occurred_at',
      settings: 'id',
    });
    this.version(2).stores({
      practiceSessions: 'id, mode, completed_at',
    });
    // Версия 3: FSRS вместо лестницы интервалов. Индексы те же, меняется содержимое записей.
    this.version(3)
      .stores({})
      .upgrade(async (tx) => {
        const stored = await tx.table('settings').get('settings');
        const settings = upgradeSettings(stored ?? {});
        if (stored) await tx.table('settings').put(settings);
        const states = await tx.table('reviewStates').toArray();
        const attempts = await tx.table('attempts').toArray();
        await tx.table('reviewStates').bulkPut(upgradeStates(states, attempts, settings.day_boundary_hour));
      });
    // Версия 4: типы карточек и поля для новых упражнений.
    this.version(4)
      .stores({})
      .upgrade(async (tx) => {
        const stored = await tx.table('settings').get('settings');
        if (stored) await tx.table('settings').put(upgradeSettings(stored));
        const concepts = await tx.table('concepts').toArray();
        await tx.table('concepts').bulkPut(concepts.map(upgradeConcept));
      });
  }
}

export const db = new AppDB();
