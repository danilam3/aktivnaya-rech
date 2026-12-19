import type { Concept, PromptType } from './types';

export const PROMPT_TEXT: Record<PromptType, (term: string) => string> = {
  explain: (t) => `Объясни своими словами, что такое «${t}».`,
  example: (t) => `Приведи новый пример для «${t}» — не тот, что в карточке.`,
  contrast: (t) => `Чем «${t}» отличается от похожего понятия?`,
  use: (t) => `Употреби «${t}» в естественной фразе или ситуации.`,
};

/** Какие формы вопроса доступны: только те, для которых есть материал для сверки. */
export function availablePrompts(c: Concept): PromptType[] {
  const list: PromptType[] = ['explain'];
  if (c.example.trim()) list.push('example');
  if (c.contrast_concept.trim() || c.contrast_note.trim()) list.push('contrast');
  if (c.usage_patterns.trim()) list.push('use');
  return list;
}

/** Чередуем формы вопроса, чтобы повторение не сводилось к узнаванию. */
export function pickPrompt(c: Concept, attemptCount: number): PromptType {
  const list = availablePrompts(c);
  return list[attemptCount % list.length];
}
