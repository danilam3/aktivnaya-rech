import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { AppDB, db } from './db';
import { activateConcept, addDrafts, deleteConcept, getQueue, recordReview, restoreConcept } from './repo';
import { exportAll, importReplace, validateBackup } from './backup';
import { addDays, today } from '../domain/dates';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

async function makeDueConcept() {
  await addDrafts([{ term: 'апофения', context: 'подкаст' }]);
  const c = (await db.concepts.toArray())[0];
  await activateConcept({ ...c, own_explanation: 'видеть закономерности там, где их нет' });
  // Делаем карточку «на сегодня».
  await db.reviewStates.update(c.id, { due_date: today() });
  return c.id;
}

describe('репозиторий', () => {
  it('черновик нельзя отправить в повторение без своего объяснения', async () => {
    await addDrafts([{ term: 'x', context: '' }]);
    const c = (await db.concepts.toArray())[0];
    await expect(activateConcept(c)).rejects.toThrow(/своими словами/);
  });

  it('черновики не попадают в очередь, активные — попадают', async () => {
    await addDrafts([{ term: 'черновик', context: '' }]);
    const id = await makeDueConcept();
    const q = await getQueue();
    expect(q.items.map((i) => i.concept.id)).toEqual([id]);
  });

  it('оценка сохраняет попытку и переносит срок', async () => {
    const id = await makeDueConcept();
    await recordReview(id, 'good', 'explain');
    const state = await db.reviewStates.get(id);
    expect(state!.due_date > today()).toBe(true);
    expect(state!.stability).toBeGreaterThan(0);
    expect((await db.attempts.toArray())[0].next_due_date).toBe(state!.due_date);
    expect(await db.attempts.count()).toBe(1);
    expect((await getQueue()).items).toHaveLength(0);
  });

  it('удаление можно отменить', async () => {
    const id = await makeDueConcept();
    await recordReview(id, 'good', 'explain');
    const snap = await deleteConcept(id);
    expect(await db.concepts.count()).toBe(0);
    await restoreConcept(snap!);
    expect(await db.concepts.count()).toBe(1);
    expect(await db.attempts.count()).toBe(1);
  });

  it('экспорт → импорт восстанавливает всё', async () => {
    const id = await makeDueConcept();
    await recordReview(id, 'hard', 'explain');
    const backup = JSON.parse(JSON.stringify(await exportAll()));
    expect(validateBackup(backup)).toBeNull();
    await Promise.all(db.tables.map((t) => t.clear()));
    await importReplace(backup);
    expect(await db.concepts.count()).toBe(1);
    expect(await db.reviewStates.count()).toBe(1);
    expect(await db.attempts.count()).toBe(1);
  });

  it('импорт отвергает чужой файл', () => {
    expect(validateBackup({ foo: 1 })).toMatch(/не резервная копия/);
  });
});

describe('практика', () => {
  it('слабое понятие из практики переносится на завтра', async () => {
    const { savePracticeSession } = await import('./repo');
    const id = await makeDueConcept();
    await db.reviewStates.update(id, { due_date: addDays(today(), 10) });
    const r = await savePracticeSession({
      id: 's1', mode: 'written', started_at: new Date().toISOString(), completed_at: new Date().toISOString(),
      concept_ids: [id], prompt: 't', preparation_seconds: 0, target_seconds: 300, actual_seconds: 280,
      word_target: 150, word_count: 140, self_ratings: { coherence: 1, accuracy: 1, clarity: 2, usage: 1 },
      reflection_note: '', content: 'текст', corrected_content: 'текст', weak_concept_ids: [id],
    });
    expect(r.movedEarlier).toBe(1);
    expect((await db.reviewStates.get(id))!.due_date).toBe(addDays(today(), 1));
  });

  it('копия версии 1 без practice_sessions импортируется', async () => {
    await makeDueConcept();
    const b = JSON.parse(JSON.stringify(await exportAll()));
    delete b.practice_sessions;
    b.schema_version = 1;
    expect(validateBackup(b)).toBeNull();
    await importReplace(b);
    expect(await db.practiceSessions.count()).toBe(0);
    expect(await db.concepts.count()).toBe(1);
  });
});

describe('переход со схемы 2 на 3', () => {
  const ago = (n: number) => addDays(today(), -n);
  const at = (n: number) => new Date(`${ago(n)}T12:00:00`).toISOString();
  const oldState = (id: string, reviewed: boolean) => ({
    concept_id: id, stage_index: reviewed ? 2 : 0, due_date: addDays(today(), 5), last_reviewed_at: reviewed ? at(1) : null,
    last_rating: reviewed ? 'good' : null, successful_reviews: reviewed ? 2 : 0, lapse_count: 0,
  });
  const oldAttempt = (id: string, n: number) => ({
    id, concept_id: 'a', occurred_at: at(n), prompt_type: 'explain', rating: 'good', response_note: 'мой ответ', next_due_date: ago(0),
  });
  const oldSettings = {
    id: 'settings', interval_days: [1, 3, 7, 14, 30], daily_new_limit: 7, daily_review_limit: 20,
    day_boundary_hour: 5, last_export_at: null, schema_version: 2,
  };

  it('база старой версии открывается, данные на месте', async () => {
    const name = 'migration-test';
    const old = new Dexie(name);
    old.version(1).stores({
      concepts: 'id, status, updated_at, created_at', reviewStates: 'concept_id, due_date',
      attempts: 'id, concept_id, occurred_at', settings: 'id',
    });
    old.version(2).stores({ practiceSessions: 'id, mode, completed_at' });
    await old.table('reviewStates').bulkAdd([oldState('a', true), oldState('b', false)]);
    await old.table('attempts').bulkAdd([oldAttempt('1', 4), oldAttempt('2', 1)]);
    await old.table('settings').add(oldSettings);
    old.close();

    const fresh = new AppDB(name);
    const a = (await fresh.reviewStates.get('a'))!;
    expect(a.stability).toBeGreaterThan(0);
    expect(a.due_date).toBe(addDays(today(), 5));
    expect(a).not.toHaveProperty('stage_index');
    expect((await fresh.reviewStates.get('b'))!.stability).toBeNull();
    expect((await fresh.attempts.get('1'))!.response_note).toBe('мой ответ');
    const s = (await fresh.settings.get('settings'))!;
    expect(s).toMatchObject({ target_retention: 0.9, daily_new_limit: 7, daily_review_limit: 20, day_boundary_hour: 5, schema_version: 3 });
    expect(s).not.toHaveProperty('interval_days');
    await fresh.delete();
  });

  it('копия версии 2 импортируется и переводится на FSRS', async () => {
    await makeDueConcept();
    const b = JSON.parse(JSON.stringify(await exportAll()));
    Object.assign(b, {
      schema_version: 2, review_states: [oldState('a', true)], attempts: [oldAttempt('1', 4), oldAttempt('2', 1)], settings: oldSettings,
    });
    expect(validateBackup(b)).toBeNull();
    await importReplace(b);
    expect((await db.reviewStates.get('a'))!.stability).toBeGreaterThan(0);
    expect((await db.settings.get('settings'))!.target_retention).toBe(0.9);
  });

  it('новая копия импортируется без пересчёта', async () => {
    const id = await makeDueConcept();
    await recordReview(id, 'hard', 'explain');
    const before = await db.reviewStates.get(id);
    const b = JSON.parse(JSON.stringify(await exportAll()));
    expect(b.schema_version).toBe(3);
    await importReplace(b);
    expect(await db.reviewStates.get(id)).toEqual(before);
  });
});
