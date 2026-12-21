import { describe, expect, it } from 'vitest';
import { buildQuestion, findNeighbour, hidesTerm, pickPrompt, PROMPT_LABELS, retryPrompt } from './prompts';
import type { Concept, PromptType } from './types';

const card = (o: Partial<Concept> = {}): Concept => ({
  id: 'a', kind: 'concept', term: 'апофения', context_note: '', source_sentence: '', source_definition: '', source_reference: '',
  own_explanation: 'видеть связи там, где их нет', example: '', contrast_concept: '', contrast_concept_id: null, contrast_note: '',
  usage_patterns: '', personal_examples: [], tags: [], status: 'learning', created_at: '', updated_at: '', archived_at: null, ...o,
});
const ALL = Object.keys(PROMPT_LABELS) as PromptType[];
const full = card({
  source_sentence: 'Это чистая апофения.',
  own_explanation: 'Апофения — видеть связи там, где их нет; в отличие от парейдолии, не про образы.',
  example: 'Апофенией страдал сосед, а не парейдолией.',
  contrast_concept: 'парейдолия', contrast_note: 'образы', usage_patterns: 'впасть в апофению',
});
const neighbour = card({ id: 'b', term: 'парейдолия' });

describe('вопросы', () => {
  it('упражнения со скрытым термином нигде его не показывают', () => {
    for (const p of ALL.filter(hidesTerm)) {
      const q = buildQuestion(p, full, neighbour)!;
      expect(`${q.text} ${q.quote}`, p).not.toMatch(/апофен/i);
      expect(q.quote, p).toContain('_____');
    }
  });

  it('«одно из двух» прячет и соседа', () => {
    expect(buildQuestion('choose', full, neighbour)!.quote).not.toMatch(/парейдол/i);
    expect(buildQuestion('choose', full, null)).toBeNull();
  });

  it('без материала упражнения нет', () => {
    const bare = card();
    const available = ALL.filter((p) => buildQuestion(p, bare, null));
    expect(available.sort()).toEqual(['explain', 'recall', 'sentence']);
    expect(buildQuestion('cloze', card({ source_sentence: 'Здесь другого слова нет.' }), null)).toBeNull();
    expect(buildQuestion('recall', card({ own_explanation: 'Апофения!' }), null)).toBeNull();
  });

  it('«отличи» называет соседа', () => {
    expect(buildQuestion('contrast', full, null)!.text).toBe('Чем «апофения» отличается от «парейдолия»?');
    expect(buildQuestion('contrast', card({ contrast_note: 'x' }), null)!.text).toMatch(/похожего понятия/);
  });
});

describe('выбор упражнения', () => {
  const word = { ...full, kind: 'word' as const };
  const series = (c: Concept, n: Concept | null, stability: number | null, count: number) => {
    const h: PromptType[] = [];
    for (let i = 0; i < count; i++) h.push(pickPrompt(c, n, stability, h));
    return h;
  };

  it('слово: сначала пропуск и смысл → слово, позже своё предложение', () => {
    expect(series(word, neighbour, null, 3)).toEqual(['cloze', 'recall', 'cloze']);
    expect(series(word, neighbour, 10, 4).sort()).toEqual(['choose', 'contrast', 'recall', 'sentence']);
    expect(series(word, neighbour, 60, 1)).toEqual(['sentence']);
  });

  it('понятие: объяснить, затем узнать по примеру', () => {
    expect(series(full, neighbour, null, 2)).toEqual(['explain', 'identify']);
    expect(new Set(series(full, neighbour, 60, 6)).size).toBe(6);
  });

  it('слову не дают упражнений понятия, и наоборот', () => {
    for (const s of [null, 10, 60]) {
      expect(series(word, neighbour, s, 8)).not.toContain('identify');
      expect(series(full, neighbour, s, 8)).not.toContain('cloze');
    }
  });

  it('пустая карточка всегда получает посильный вопрос', () => {
    for (const kind of ['word', 'concept'] as const)
      for (const s of [null, 10, 60]) {
        const c = card({ kind });
        expect(buildQuestion(pickPrompt(c, null, s, []), c, null)).not.toBeNull();
      }
    expect(pickPrompt(card({ kind: 'word', own_explanation: 'апофения' }), null, null, [])).toBe('explain');
  });

  it('повтор после «Не вспомнил»', () => {
    expect(retryPrompt(word)).toBe('recall');
    expect(retryPrompt(full)).toBe('explain');
  });
});

describe('карточка похожего понятия', () => {
  const other = card({ id: 'c', term: 'другое' });
  it('ссылка важнее названия, название ищется без учёта регистра', () => {
    expect(findNeighbour(card({ contrast_concept: 'парейдолия', contrast_concept_id: 'c' }), [neighbour, other])!.id).toBe('c');
    expect(findNeighbour(card({ contrast_concept: ' Парейдолия' }), [neighbour, other])!.id).toBe('b');
  });
  it('себя соседом не считает, удалённую карточку не находит', () => {
    const self = card({ contrast_concept: 'апофения', contrast_concept_id: 'a' });
    expect(findNeighbour(self, [self, other])).toBeNull();
    expect(findNeighbour(card({ contrast_concept_id: 'нет' }), [other])).toBeNull();
  });
});
