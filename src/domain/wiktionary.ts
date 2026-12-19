/**
 * Разбор статьи Викисловаря (ru.wiktionary.org) из вики-разметки в список значений.
 * Чистая функция без сети — её легко тестировать.
 */

export interface DictMeaning {
  definition: string;
  /** Пометки: «лингв.», «разг.», «перен.»… */
  labels: string[];
  examples: string[];
  synonyms: string[];
  /** Номер омонима (I, II…), если у слова их несколько. */
  homonym: string | null;
}

export interface DictEntry {
  title: string;
  /** Код языка раздела, из которого взяты значения (ru, en, …). */
  lang: string;
  meanings: DictMeaning[];
}

export const LANG_NAMES: Record<string, string> = {
  ru: 'русский', en: 'английский', de: 'немецкий', fr: 'французский', es: 'испанский', it: 'итальянский',
  la: 'латинский', uk: 'украинский', be: 'белорусский', pl: 'польский', grc: 'древнегреческий', el: 'греческий',
};

const LABEL_ALIASES: Record<string, string> = { 'п.': 'перен.', 'разг': 'разг.' };

interface Ctx {
  labels: string[];
  examples: string[];
  synonyms: string[];
}

/** Разбивает содержимое шаблона по «|» верхнего уровня (не внутри {{…}} и [[…]]). */
function splitParams(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === '{{' || two === '[[') { depth++; cur += two; i++; continue; }
    if (two === '}}' || two === ']]') { depth--; cur += two; i++; continue; }
    if (s[i] === '|' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += s[i];
  }
  out.push(cur);
  return out;
}

function namedParam(params: string[], name: string): string | null {
  const p = params.find((x) => x.trim().startsWith(`${name}=`));
  return p ? p.slice(p.indexOf('=') + 1) : null;
}

function linksToList(s: string): string[] {
  return cleanText(s)
    .split(/[,;]/)
    .map((x) => x.trim().replace(/^[а-яё]+\.:\s*/i, '')) // «частичн.: причинный» → «причинный»
    .filter((x) => x && x !== '—' && x !== '-');
}

function renderTemplate(inner: string, ctx: Ctx): string {
  const params = splitParams(inner);
  const name = params[0].trim();
  const lower = name.toLowerCase();
  if (lower === 'пример') {
    const text = render(params[1] ?? '', ctx).trim();
    if (text && !text.includes('=')) ctx.examples.push(cleanText(text));
    return '';
  }
  if (lower === 'семантика') {
    const syn = namedParam(params, 'синонимы');
    if (syn) ctx.synonyms.push(...linksToList(render(syn, ctx)));
    return '';
  }
  if (lower === 'выдел' || lower === 'выделить') return render(params[1] ?? '', ctx);
  if (lower === 'помета' || lower === 'помета.') {
    const l = render(params[1] ?? '', ctx).trim();
    if (l) ctx.labels.push(l);
    return '';
  }
  if (lower === 'итп' || lower === 'и т. п.') return 'и т. п.';
  if (lower === 'итд' || lower === 'и т. д.') return 'и т. д.';
  // Пометки вида {{лингв.|ru}}, {{разг.}}, {{перен.|ru}}.
  if (name.endsWith('.') && name.length <= 20) {
    ctx.labels.push(LABEL_ALIASES[name] ?? name);
    return '';
  }
  return '';
}

/** Раскрывает шаблоны {{…}}, начиная с внешних; вложенные обрабатываются рекурсивно. */
function render(s: string, ctx: Ctx): string {
  let out = '';
  let i = 0;
  while (i < s.length) {
    const start = s.indexOf('{{', i);
    if (start === -1) { out += s.slice(i); break; }
    out += s.slice(i, start);
    let depth = 0;
    let j = start;
    for (; j < s.length; j++) {
      if (s.startsWith('{{', j)) { depth++; j++; }
      else if (s.startsWith('}}', j)) { depth--; j++; if (depth === 0) break; }
    }
    if (depth !== 0) { out += s.slice(start); break; } // незакрытый шаблон — оставляем как есть
    out += renderTemplate(s.slice(start + 2, j - 1), ctx);
    i = j + 1;
  }
  return out;
}

export function cleanText(s: string): string {
  return s
    .replace(/<ref[^>]*\/>/g, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'''|''/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#?\w+;/g, (m) => ({ '&mdash;': '—', '&ndash;': '–', '&quot;': '"', '&amp;': '&' })[m] ?? '')
    .replace(/\[\d+\]/g, '') // сноски [1]
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:)])/g, '$1')
    .replace(/\(\s+/g, '(')
    .trim();
}

/** Вырезает раздел языка: от «= {{-ru-}} =» до следующего раздела первого уровня. */
function languageSections(wikitext: string): { lang: string; body: string }[] {
  const re = /^=\s*\{\{-([a-z-]+?)-(?:\|[^}]*)?\}\}\s*=\s*$/gm;
  const marks: { lang: string; index: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(wikitext))) marks.push({ lang: m[1], index: m.index, end: m.index + m[0].length });
  return marks.map((mk, k) => ({ lang: mk.lang, body: wikitext.slice(mk.end, marks[k + 1]?.index ?? wikitext.length) }));
}

function sectionBlocks(body: string, title: string): { text: string; index: number }[] {
  const re = new RegExp(`^=+\\s*${title}\\s*=+\\s*$`, 'gm');
  const res: { text: string; index: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const start = m.index + m[0].length;
    const next = body.slice(start).search(/^=/m);
    res.push({ text: body.slice(start, next === -1 ? undefined : start + next), index: m.index });
  }
  return res;
}

const ROMAN = /^=+\s*\{\{заголовок\|([IVX]+)[^}]*\}\}\s*=+\s*$/gm;

function listItems(block: string): string[] {
  return block
    .split('\n')
    .filter((l) => /^#(?![:*#])/.test(l))
    .map((l) => l.replace(/^#\s*/, ''));
}

export function parseWiktionary(title: string, wikitext: string): DictEntry | null {
  const sections = languageSections(wikitext);
  if (!sections.length) return null;
  const withMeanings = sections.filter((s) => /=+\s*Значение\s*=+/.test(s.body));
  const section = withMeanings.find((s) => s.lang === 'ru') ?? withMeanings[0];
  if (!section) return null;

  const homonyms: { label: string; index: number }[] = [];
  let hm: RegExpExecArray | null;
  ROMAN.lastIndex = 0;
  while ((hm = ROMAN.exec(section.body))) homonyms.push({ label: hm[1], index: hm.index });
  const homonymAt = (pos: number) => [...homonyms].reverse().find((h) => h.index < pos)?.label ?? null;

  const synonymBlocks = sectionBlocks(section.body, 'Синонимы');
  const meanings: DictMeaning[] = [];

  const meaningBlocks = sectionBlocks(section.body, 'Значение');
  meaningBlocks.forEach((block, bi) => {
    // Синонимы идут после «Значения» того же омонима (до следующего «Значения»), построчно по номерам.
    const limit = meaningBlocks[bi + 1]?.index ?? Infinity;
    const synBlock = synonymBlocks.find((b) => b.index > block.index && b.index < limit);
    const synLines = synBlock ? listItems(synBlock.text) : [];
    listItems(block.text).forEach((raw, k) => {
      const ctx: Ctx = { labels: [], examples: [], synonyms: [] };
      const definition = cleanText(render(raw, ctx)).replace(/^[—–;,\s]+|[;,\s]+$/g, '');
      if (!definition || definition === '—') return;
      const extraSyn = synLines[k] ? linksToList(render(synLines[k], ctx)) : [];
      meanings.push({
        definition,
        labels: [...new Set(ctx.labels)],
        examples: ctx.examples.slice(0, 2),
        synonyms: [...new Set([...ctx.synonyms, ...extraSyn])].slice(0, 6),
        homonym: homonyms.length > 1 ? homonymAt(block.index) : null,
      });
    });
  });
  return meanings.length ? { title, lang: section.lang, meanings } : null;
}
