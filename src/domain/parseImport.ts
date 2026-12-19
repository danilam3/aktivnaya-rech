export interface ParsedLine {
  term: string;
  context: string;
  /** Такой термин уже есть в базе или повторяется во вставке. */
  duplicate: boolean;
}

const BULLET = /^\s*(?:[-*•·–—]|\d+[.)]|\[[ xX]?\]|☐|☑|✓|✔)\s+/;
// Разделитель термина и контекста: тире с пробелами, «:» с пробелом после, или табуляция.
const SEPARATOR = /\s+[—–-]\s+|:\s+|\t+/;

export const normalizeTerm = (t: string) => t.trim().toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ');

/**
 * Разбирает текст, скопированный из заметок: одна строка — одно понятие.
 * «апофения — в подкасте» → термин «апофения», контекст «в подкасте».
 */
export function parseImport(text: string, existingTerms: Iterable<string> = []): ParsedLine[] {
  const seen = new Set<string>();
  for (const t of existingTerms) seen.add(normalizeTerm(t));

  const result: ParsedLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(BULLET, '').trim();
    if (!line) continue;
    const match = SEPARATOR.exec(line);
    let term = line;
    let context = '';
    if (match && match.index > 0) {
      term = line.slice(0, match.index).trim();
      context = line.slice(match.index + match[0].length).trim();
    }
    term = term.replace(/^["«„“]|["»“”]$/g, '').trim();
    if (!term) continue;
    const key = normalizeTerm(term);
    result.push({ term, context, duplicate: seen.has(key) });
    seen.add(key);
  }
  return result;
}
