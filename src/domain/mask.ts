/**
 * Прячет слово в тексте вместе с его формами: «апофения» закроет и «апофению», и «апофенией».
 * Без словаря: сравниваются основы. Лучше спрятать лишнее однокоренное слово, чем показать ответ.
 */

export const BLANK = '_____';

const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[-'’][\p{L}\p{N}\p{M}]+)*/gu;

// Окончания и суффиксы инфинитива; длинные проверяются раньше коротких.
const ENDINGS = [
  'овать', 'евать', 'иями', 'ями', 'ами', 'ией', 'иям', 'ием', 'иях', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими',
  'ать', 'ять', 'еть', 'ить', 'уть', 'ая', 'яя', 'ое', 'ее', 'ой', 'ей', 'ый', 'ий', 'ые', 'ие', 'ых', 'их', 'ую', 'юю',
  'ов', 'ев', 'ам', 'ям', 'ом', 'ем', 'ах', 'ях', 'ия', 'ию', 'ии', 'ть', 'ти',
  'а', 'я', 'о', 'е', 'у', 'ю', 'ы', 'и', 'ь', 'й',
].sort((a, b) => b.length - a.length);

/** Нижний регистр, «ё» как «е», без знаков ударения. */
const norm = (w: string) => w.normalize('NFC').replace(/[\u0300\u0301]/g, '').toLocaleLowerCase('ru').replace(/ё/g, 'е');

function stem(word: string): string {
  let w = norm(word);
  if (w.length > 5) w = w.replace(/(ся|сь)$/, '');
  const ending = ENDINGS.find((e) => w.endsWith(e) && w.length - e.length >= 3);
  if (ending) w = w.slice(0, -ending.length);
  // У длинных основ конец может чередоваться: «амбивалентный» — «амбивалентен».
  return w.length >= 7 ? w.slice(0, -1) : w;
}

/** Сколько букв может идти после основы, чтобы слово ещё считалось формой того же слова. */
const maxTail = (s: string) => (s.length <= 2 ? 2 : s.length === 3 ? 3 : s.length <= 5 ? 4 : Infinity);

function termStems(term: string): string[] {
  const words = term.match(WORD) ?? [];
  // Предлоги и союзы внутри термина прятать по всему тексту не нужно.
  const content = words.filter((w) => w.length >= 4);
  return (content.length ? content : words).map(stem);
}

export function maskTerms(text: string, terms: string[]): { text: string; hits: number } {
  const stems = terms.flatMap(termStems);
  let hits = 0;
  const masked = text.replace(WORD, (word) => {
    const w = norm(word);
    if (!stems.some((s) => w.startsWith(s) && w.length - s.length <= maxTail(s))) return word;
    hits++;
    return BLANK;
  });
  return { text: masked, hits };
}

/** Осталось ли в тексте что-то, кроме пропусков. */
export const hasContent = (masked: string) => /[\p{L}\p{N}]/u.test(masked);

/** «эвристика доступности» → «Э… д…» */
export const firstLetters = (term: string) => (term.match(WORD) ?? []).map((w) => `${w[0]}…`).join(' ');
