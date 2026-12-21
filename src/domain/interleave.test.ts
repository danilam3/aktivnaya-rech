import { describe, expect, it } from 'vitest';
import { interleave } from './interleave';

const D = '2026-12-19';
const item = (id: string, o: { tags?: string[]; contrast?: string; due?: string } = {}) => ({
  concept: { id, term: id, tags: o.tags ?? [], contrast_concept: o.contrast ?? '', contrast_concept_id: null as string | null },
  state: { due_date: o.due ?? D },
});
/** Повторяемая псевдослучайность, чтобы тест не зависел от везения. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const ids = (q: ReturnType<typeof item>[]) => q.map((i) => i.concept.id);
const seeds = Array.from({ length: 50 }, (_, i) => i + 1);

describe('перемешивание очереди', () => {
  it('ничего не теряет и не дублирует', () => {
    const q = [item('а'), item('б', { tags: ['x'] }), item('в', { tags: ['x'] }), item('г', { contrast: 'а' })];
    for (const s of seeds) expect(ids(interleave(q, seeded(s))).sort()).toEqual(ids(q).sort());
    expect(interleave([], Math.random)).toEqual([]);
  });

  it('просроченные раньше сегодняшних', () => {
    const q = [item('сегодня'), item('вчера', { due: '2026-12-18' }), item('давно', { due: '2026-12-01' })];
    for (const s of seeds) expect(ids(interleave(q, seeded(s)))).toEqual(['давно', 'вчера', 'сегодня']);
  });

  it('порядок внутри срока меняется', () => {
    const q = ['а', 'б', 'в', 'г', 'д'].map((id) => item(id));
    expect(new Set(seeds.map((s) => ids(interleave(q, seeded(s))).join())).size).toBeGreaterThan(10);
  });

  it('общий тег не идёт подряд, если это возможно', () => {
    const q = [
      ...['а1', 'а2', 'а3'].map((id) => item(id, { tags: ['Логика'] })),
      ...['б1', 'б2'].map((id) => item(id, { tags: ['логика речи'] })),
    ];
    for (const s of seeds) {
      const r = interleave(q, seeded(s));
      r.slice(1).forEach((x, i) => expect(x.concept.tags[0]).not.toBe(r[i].concept.tags[0]));
    }
  });

  it('соседи по ссылке разнесены, даже если карточку переименовали', () => {
    const linked = item('а');
    const q = [{ ...linked, concept: { ...linked.concept, contrast_concept_id: 'б' } }, ...['б', '1', '2', '3', '4'].map((id) => item(id))];
    for (const s of seeds) {
      const r = ids(interleave(q as ReturnType<typeof item>[], seeded(s)));
      expect(Math.abs(r.indexOf('а') - r.indexOf('б'))).toBeGreaterThan(3);
    }
  });

  it('соседи по «отличи» разнесены минимум на три карточки', () => {
    const q = [item('апофения', { contrast: 'Парейдолия, совпадение' }), item('парейдолия'), ...['1', '2', '3', '4'].map((id) => item(id))];
    for (const s of seeds) {
      const r = ids(interleave(q, seeded(s)));
      expect(Math.abs(r.indexOf('апофения') - r.indexOf('парейдолия'))).toBeGreaterThan(3);
    }
  });
});
