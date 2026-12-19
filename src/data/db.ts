import Dexie, { type Table } from 'dexie';
import type { AppSettings, Concept, ReviewAttempt, ReviewState } from '../domain/types';

export class AppDB extends Dexie {
  concepts!: Table<Concept, string>;
  reviewStates!: Table<ReviewState, string>;
  attempts!: Table<ReviewAttempt, string>;
  settings!: Table<AppSettings, string>;

  constructor(name = 'aktivnaya-rech') {
    super(name);
    // При изменении схемы добавляйте новую версию с .upgrade(), а не правьте эту.
    this.version(1).stores({
      concepts: 'id, status, updated_at, created_at',
      reviewStates: 'concept_id, due_date',
      attempts: 'id, concept_id, occurred_at',
      settings: 'id',
    });
  }
}

export const db = new AppDB();
