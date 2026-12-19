import { parseWiktionary, type DictEntry } from '../domain/wiktionary';

const API = 'https://ru.wiktionary.org/w/api.php';

export interface LookupResult {
  entry: DictEntry | null;
  url: string;
  /** Похожие статьи, если точного совпадения нет. */
  suggestions: string[];
}

export const wiktionaryUrl = (title: string) => `https://ru.wiktionary.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

async function api(params: Record<string, string>, signal: AbortSignal): Promise<any> {
  const qs = new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params });
  const res = await fetch(`${API}?${qs}`, { signal });
  if (!res.ok) throw new Error(`Словарь ответил ошибкой ${res.status}.`);
  return res.json();
}

async function fetchPage(title: string, signal: AbortSignal): Promise<{ title: string; wikitext: string } | null> {
  const d = await api({ action: 'parse', page: title, prop: 'wikitext', redirects: '1' }, signal);
  if (d.error) {
    if (d.error.code === 'missingtitle' || d.error.code === 'invalidtitle') return null;
    throw new Error(d.error.info ?? 'Ошибка словаря.');
  }
  return { title: d.parse.title, wikitext: d.parse.wikitext };
}

/** Ищет слово в Викисловаре. Работает только при наличии интернета. */
export async function lookupWord(term: string): Promise<LookupResult> {
  const q = term.trim();
  if (!q) throw new Error('Сначала введите термин.');
  if (!navigator.onLine) throw new Error('Нет интернета. Словарь доступен только онлайн — карточку можно заполнить и вручную.');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const candidates = [...new Set([q, q.toLocaleLowerCase('ru')])];
    for (const c of candidates) {
      const page = await fetchPage(c, ctrl.signal);
      if (page) {
        const entry = parseWiktionary(page.title, page.wikitext);
        return { entry, url: wiktionaryUrl(page.title), suggestions: [] };
      }
    }
    const os = await api({ action: 'opensearch', search: q, limit: '6', namespace: '0' }, ctrl.signal);
    let suggestions: string[] = (Array.isArray(os?.[1]) ? os[1] : []).filter(
      (s: string) => s.toLocaleLowerCase('ru') !== q.toLocaleLowerCase('ru'),
    );
    // Словосочетания часто нет целиком — предлагаем искать по отдельным словам.
    if (!suggestions.length && /\s/.test(q)) suggestions = q.split(/\s+/).filter((w) => w.length > 3);
    return { entry: null, url: wiktionaryUrl(q), suggestions };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw new Error('Словарь не ответил за 10 секунд. Попробуйте ещё раз.');
    if (e instanceof TypeError) throw new Error('Не удалось связаться со словарём. Проверьте интернет.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
