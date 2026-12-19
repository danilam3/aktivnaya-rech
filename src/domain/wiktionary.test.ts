import { describe, expect, it } from 'vitest';
import { cleanText, parseWiktionary } from './wiktionary';

// Фрагменты повторяют структуру реальных статей ru.wiktionary.org.
const CONNOTATION = `= {{-ru-}} =
=== Семантические свойства ===

==== Значение ====
# {{лингв.|ru}} устойчивая [[ассоциация]] в языковом сознании говорящего, которую вызывает [[употребление]] какого-либо слова {{пример|Самое слово «смех» приобретает то одни, то другие {{выдел|коннотации}}.|С. С. Аверинцев|Бахтин|1993|источник=НКРЯ}}

==== Синонимы ====
# [[созначение]]
#

==== Антонимы ====
# —

=== Перевод ===
{{перев-блок}}
`;

const KEY = `= {{-ru-}} =
== {{заголовок|I}} ==
=== Семантические свойства ===
==== Значение ====
{{прото|то, что отпирает}}
# [[твёрдый]] [[стержень]] для [[запирание|запирания]] [[замок|замко́в]] {{семантика|синонимы=—|гиперонимы=[[инструмент]]}} {{пример|{{выдел|Ключ}} от двери.}} {{пример|Дубликат {{выдел|ключей}}.}} {{пример|Третий пример.}}
# {{п.|ru}} что-либо, помогающее понять, {{пример|{{выдел|Ключ}} к разгадке.}}
# {{истор.|ru}} {{помета|в дореволюционной России}} — знак камергера [1] {{пример||перевод=}}
#
=== Этимология ===
== {{заголовок|II}} ==
==== Значение ====
# [[естественный]] [[источник]] [[вода|воды]]; [[родник]] {{пример|В лесу бьёт {{выдел|ключ}}.}}
#
==== Синонимы ====
# [[источник]], [[родник]]

= {{-uk-}} =
==== Значение ====
# {{as ru}} {{пример||перевод=}}
`;

const ENGLISH_ONLY = `= {{-en-}} =
==== Значение ====
# [[счастливая]] [[случайность]], [[находка]] {{пример|It was pure serendipity.|перевод=Это была чистая случайность.}}
`;

describe('разбор Викисловаря', () => {
  it('одно значение: пометка, пример, синоним', () => {
    const e = parseWiktionary('коннотация', CONNOTATION)!;
    expect(e.lang).toBe('ru');
    expect(e.meanings).toHaveLength(1);
    const m = e.meanings[0];
    expect(m.definition).toBe(
      'устойчивая ассоциация в языковом сознании говорящего, которую вызывает употребление какого-либо слова',
    );
    expect(m.labels).toEqual(['лингв.']);
    expect(m.examples).toEqual(['Самое слово «смех» приобретает то одни, то другие коннотации.']);
    expect(m.synonyms).toEqual(['созначение']);
    expect(m.homonym).toBeNull();
  });

  it('омонимы, пометки-сокращения, сноски; синонимы не перепутаны между омонимами', () => {
    const e = parseWiktionary('ключ', KEY)!;
    expect(e.meanings.map((m) => m.homonym)).toEqual(['I', 'I', 'I', 'II']);
    const [first, second, third, spring] = e.meanings;
    expect(first.definition).toBe('твёрдый стержень для запирания замко́в');
    expect(first.examples).toEqual(['Ключ от двери.', 'Дубликат ключей.']); // не больше двух
    expect(first.synonyms).toEqual([]);
    expect(second.labels).toEqual(['перен.']);
    expect(second.definition).toBe('что-либо, помогающее понять');
    expect(third.labels).toEqual(['истор.', 'в дореволюционной России']);
    expect(third.definition).toBe('знак камергера');
    expect(third.examples).toEqual([]);
    expect(spring.synonyms).toEqual(['источник', 'родник']);
  });

  it('берёт русский раздел, а если его нет — первый с значениями', () => {
    expect(parseWiktionary('ключ', KEY)!.lang).toBe('ru');
    const en = parseWiktionary('serendipity', ENGLISH_ONLY)!;
    expect(en.lang).toBe('en');
    expect(en.meanings[0].definition).toBe('счастливая случайность, находка');
    expect(en.meanings[0].examples).toEqual(['It was pure serendipity.']);
  });

  it('пустая или чужая разметка — null', () => {
    expect(parseWiktionary('x', 'просто текст')).toBeNull();
    expect(parseWiktionary('x', '= {{-ru-}} =\n==== Значение ====\n#\n')).toBeNull();
  });

  it('cleanText убирает ссылки, разметку и сноски', () => {
    expect(cleanText("[[замок|замко́в]] '''жирный''' <ref>сноска</ref>текст&nbsp;[2] ,")).toBe('замко́в жирный текст,');
  });
});
