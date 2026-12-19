import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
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
    expect(state!.due_date).toBe(addDays(today(), 3));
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

describe('пример', () => {
  it('добавляет готовую карточку в очередь на сегодня и черновик', async () => {
    const { addExample } = await import('./repo');
    await addExample();
    const q = await getQueue();
    expect(q.items.map((i) => i.concept.term)).toEqual(['апофения']);
    const drafts = await db.concepts.where('status').equals('draft').toArray();
    expect(drafts.map((c) => c.term)).toEqual(['эвристика доступности']);
  });
});
