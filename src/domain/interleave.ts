import type { Concept, ReviewState } from './types';

interface Item {
  concept: Pick<Concept, 'id' | 'term' | 'tags' | 'contrast_concept' | 'contrast_concept_id'>;
  state: Pick<ReviewState, 'due_date'>;
}

/** Сколько карточек стараемся поставить между соседями по «отличи». */
const CONTRAST_GAP = 3;

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е');

/**
 * Порядок очереди: более ранние сроки — первыми, внутри одного срока — вперемешку.
 * Карточки с общим тегом не идут подряд, соседи по «отличи» разнесены,
 * насколько это позволяет состав очереди. Случайность передаётся снаружи.
 */
export function interleave<T extends Item>(items: T[], random: () => number): T[] {
  const info = items.map((item) => ({
    item,
    term: norm(item.concept.term),
    tags: new Set(item.concept.tags.map(norm)),
    // В поле «похожее понятие» может быть перечислено несколько слов.
    contrasts: new Set(item.concept.contrast_concept.split(/[,;/]/).map(norm).filter(Boolean)),
  }));
  type Info = (typeof info)[number];
  const refersTo = (a: Info, b: Info) =>
    a.contrasts.has(b.term) || a.item.concept.contrast_concept_id === b.item.concept.id;
  const contrast = (a: Info, b: Info) => refersTo(a, b) || refersTo(b, a);
  const sameTag = (a: Info, b: Info) => [...a.tags].some((t) => b.tags.has(t));

  const groups = new Map<string, Info[]>();
  for (const i of info) {
    const g = groups.get(i.item.state.due_date);
    if (g) g.push(i);
    else groups.set(i.item.state.due_date, [i]);
  }

  const result: Info[] = [];
  for (const day of [...groups.keys()].sort()) {
    const rest = groups.get(day)!.map((x) => ({ x, conflicts: 0, tie: random() }));
    for (const a of rest) for (const b of rest) if (a !== b && (contrast(a.x, b.x) || sameTag(a.x, b.x))) a.conflicts++;

    while (rest.length) {
      const recent = result.slice(-CONTRAST_GAP);
      const last = recent.at(-1);
      const penalty = (x: Info) => {
        let p = last && sameTag(last, x) ? 2 : 0;
        // Чем ближе сосед по «отличи», тем хуже место.
        recent.forEach((r, i) => {
          if (contrast(r, x)) p += i + 1 + (CONTRAST_GAP - recent.length);
        });
        return p;
      };
      // При равном штрафе первыми ставим тех, кого труднее разнести, иначе они скопятся в конце.
      const best = rest
        .map((r) => ({ r, p: penalty(r.x) }))
        .sort((a, b) => a.p - b.p || b.r.conflicts - a.r.conflicts || a.r.tie - b.r.tie)[0].r;
      rest.splice(rest.indexOf(best), 1);
      for (const o of rest) if (contrast(o.x, best.x) || sameTag(o.x, best.x)) o.conflicts--;
      result.push(best.x);
    }
  }
  return result.map((i) => i.item);
}
