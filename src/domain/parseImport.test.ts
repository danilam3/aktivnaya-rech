import { describe, expect, it } from 'vitest';
import { parseImport } from './parseImport';

describe('разбор вставки из заметок', () => {
  it('термин и контекст через разные разделители, маркеры списков', () => {
    const text = `
- апофения — в подкасте про конспирологию
• эвристика доступности
3. каузальный: «каузальная связь» в статье
☐ нарратив - в новостях
`;
    expect(parseImport(text)).toEqual([
      { term: 'апофения', context: 'в подкасте про конспирологию', duplicate: false },
      { term: 'эвристика доступности', context: '', duplicate: false },
      { term: 'каузальный', context: '«каузальная связь» в статье', duplicate: false },
      { term: 'нарратив', context: 'в новостях', duplicate: false },
    ]);
  });

  it('дефис внутри слова не режет термин', () => {
    expect(parseImport('кросс-культурный')[0].term).toBe('кросс-культурный');
  });

  it('помечает дубли с базой и внутри вставки (регистр, ё)', () => {
    const r = parseImport('Апофения\nёмкий\nемкий\nновое', ['апофения']);
    expect(r.map((x) => x.duplicate)).toEqual([true, false, true, false]);
  });
});
