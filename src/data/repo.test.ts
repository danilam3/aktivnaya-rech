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
