import { firstLetters, hasContent, maskTerms } from './mask';
import { normalizeTerm } from './parseImport';
import type { Concept, PromptType } from './types';

export const PROMPT_LABELS: Record<PromptType, string> = {
  explain: 'объяснение',
  example: 'новый пример',
  contrast: 'отличие',
  use: 'употребление',
  recall: 'смысл → слово',
  cloze: 'пропуск во фразе',
  sentence: 'своё предложение',
  identify: 'пример → понятие',
  choose: 'одно из двух',
};

/** Упражнения, где термин — это ответ: до раскрытия его нельзя показывать. */
const HIDES_TERM: ReadonlySet<PromptType> = new Set(['recall', 'cloze', 'identify', 'choose']);
export const hidesTerm = (p: PromptType) => HIDES_TERM.has(p);
/** Подсказка первой буквой — только там, где вспоминают само слово. */
export const hasHint = (p: PromptType) => p === 'recall' || p === 'cloze';
export const hintFor = (c: Concept) => firstLetters(c.term);

/** Карточка похожего понятия: по ссылке, а если её нет — по совпадению названия. */
export function findNeighbour(c: Concept, all: Concept[]): Concept | null {
  const others = all.filter((x) => x.id !== c.id);
  const byId = c.contrast_concept_id && others.find((x) => x.id === c.contrast_concept_id);
  if (byId) return byId;
  const name = normalizeTerm(c.contrast_concept);
  return (name && others.find((x) => normalizeTerm(x.term) === name)) || null;
}

export interface Question {
  text: string;
  /** Материал вопроса с уже скрытым термином. */
  quote: string | null;
}

/** Вопрос или null, если для упражнения в карточке нет материала. */
export function buildQuestion(p: PromptType, c: Concept, neighbour: Concept | null): Question | null {
  const masked = (source: string, terms = [c.term]) => {
    const m = maskTerms(source.trim(), terms);
    return hasContent(m.text) ? m : null;
  };
  const plain = (text: string): Question => ({ text, quote: null });

  switch (p) {
    case 'explain':
      return plain(`Объясни своими словами, что такое «${c.term}».`);
    case 'example':
      return c.example.trim() ? plain(`Приведи новый пример для «${c.term}» — не тот, что в карточке.`) : null;
    case 'contrast': {
      if (!c.contrast_concept.trim() && !c.contrast_note.trim()) return null;
      const other = neighbour?.term ?? c.contrast_concept.trim();
      return plain(`Чем «${c.term}» отличается от ${other ? `«${other}»` : 'похожего понятия'}?`);
    }
    case 'use':
      return c.usage_patterns.trim() ? plain(`Употреби «${c.term}» в естественной фразе или ситуации.`) : null;
    case 'sentence':
      return plain(`Составь своё предложение со словом «${c.term}» — о том, что было с тобой или вокруг.`);
    case 'recall': {
      const m = masked(c.own_explanation);
      return m && { text: 'Какое это слово?', quote: m.text };
    }
    case 'cloze': {
      const m = masked(c.source_sentence);
      return m && m.hits > 0 ? { text: 'Какое слово пропущено?', quote: m.text } : null;
    }
    case 'identify': {
      const m = masked(c.example);
      return m && { text: 'О каком понятии этот пример?', quote: m.text };
    }
    case 'choose': {
      if (!neighbour) return null;
      // Прячем оба названия: иначе ответ виден по соседу.
      const terms = [c.term, neighbour.term];
      const m = masked(c.example, terms) ?? masked(c.own_explanation, terms);
      return m && { text: 'Что здесь описано?', quote: m.text };
    }
  }
}

/** Упражнения по мере закрепления: от узнавания в контексте к самостоятельной речи. */
const LADDER: Record<Concept['kind'], [PromptType[], PromptType[], PromptType[]]> = {
  word: [
    ['cloze', 'recall'],
    ['recall', 'sentence', 'choose', 'contrast'],
    ['sentence', 'recall', 'choose', 'contrast'],
  ],
  concept: [
    ['explain', 'identify'],
    ['identify', 'choose', 'contrast', 'example'],
    ['choose', 'contrast', 'example', 'use', 'identify', 'explain'],
  ],
};

/** Ступень по устойчивости памяти FSRS: до недели, до месяца, дольше. */
const stage = (stability: number | null) => (stability === null || stability < 7 ? 0 : stability < 30 ? 1 : 2);

/**
 * Выбирает упражнение: из подходящих по ступени — то, которого дольше всего не было.
 * history — прошлые упражнения карточки, от старых к новым.
 */
export function pickPrompt(
  c: Concept,
  neighbour: Concept | null,
  stability: number | null,
  history: PromptType[],
): PromptType {
  const list = LADDER[c.kind][stage(stability)].filter((p) => buildQuestion(p, c, neighbour));
  if (!list.length) return 'explain';
  return list.reduce((best, p) => (history.lastIndexOf(p) < history.lastIndexOf(best) ? p : best));
}

/** Повтор в конце сессии после «Не вспомнил». */
export const retryPrompt = (c: Concept): PromptType =>
  c.kind === 'word' && buildQuestion('recall', c, null) ? 'recall' : 'explain';
