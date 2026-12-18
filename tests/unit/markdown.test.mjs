// Unit-Test für app/js/markdown.js (reiner Teil: parse/inline/sichereAdresse; el() braucht ein DOM und wird im E2E-Test geprüft).
// Start: node --test tests/unit/markdown.test.mjs
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.document = { createElement: () => ({}) }; // util.js wird nur importiert, nicht benutzt
const { inline, parse, sichereAdresse } = await import('../../app/js/markdown.js');

test('sichereAdresse lässt nur http und https durch', () => {
  assert.equal(sichereAdresse('https://example.org/a?b=1'), 'https://example.org/a?b=1');
  assert.equal(sichereAdresse('http://example.org'), 'http://example.org/');
  for (const schlecht of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>', 'vbscript:x', '//evil.example', 'mailto:a@b', 'ftp://x', '', ' javascript:1']) {
    assert.equal(sichereAdresse(schlecht), null, schlecht);
  }
});

test('Inline: fett, kursiv, durchgestrichen, Code', () => {
  assert.deepEqual(inline('a **b** c'), ['a ', { art: 'fett', kinder: ['b'] }, ' c']);
  assert.deepEqual(inline('*x* und _y_'), [{ art: 'kursiv', kinder: ['x'] }, ' und ', { art: 'kursiv', kinder: ['y'] }]);
  assert.deepEqual(inline('~~weg~~'), [{ art: 'durch', kinder: ['weg'] }]);
  assert.deepEqual(inline('`**kein fett**`'), [{ art: 'code', text: '**kein fett**' }]);
  assert.deepEqual(inline('snake_case_name'), ['snake_case_name'], 'Unterstriche im Wort bleiben');
  assert.deepEqual(inline('2 * 3 * 4'), ['2 * 3 * 4'], 'Sterne mit Leerzeichen bleiben');
  assert.deepEqual(inline('**offen'), ['**offen']);
});

test('Inline: unterstrichen mit __Text__', () => {
  assert.deepEqual(inline('a __b__ c'), ['a ', { art: 'unter', kinder: ['b'] }, ' c']);
  assert.deepEqual(inline('__**beides**__'), [{ art: 'unter', kinder: [{ art: 'fett', kinder: ['beides'] }] }]);
  assert.deepEqual(inline('_kursiv_ bleibt'), [{ art: 'kursiv', kinder: ['kursiv'] }, ' bleibt']);
  assert.deepEqual(inline('snake__case__name'), ['snake__case__name'], 'Doppel-Unterstriche im Wort bleiben');
  assert.deepEqual(inline('__offen'), ['__offen']);
});

test('Inline: Links', () => {
  assert.deepEqual(inline('[Seite](https://example.org)'), [{ art: 'link', href: 'https://example.org/', kinder: ['Seite'] }]);
  const boese = inline('[böse](javascript:alert(1))');
  assert.ok(boese.every((k) => typeof k === 'string'), 'gefährliche Adresse wird nie ein Link');
  assert.equal(boese.join(''), '[böse](javascript:alert(1))');
  assert.deepEqual(inline('siehe https://example.org/x.'), ['siehe ', { art: 'link', href: 'https://example.org/x', kinder: ['https://example.org/x'] }, '.']);
  assert.deepEqual(inline('[**fett**](https://a.de)')[0].kinder, [{ art: 'fett', kinder: ['fett'] }]);
});

test('Rohes HTML und Bilder bleiben Text', () => {
  for (const s of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '![bild](https://example.org/a.png)', '<a href="javascript:1">x</a>']) {
    const bloecke = parse(s);
    assert.equal(bloecke.length, 1);
    const alles = JSON.stringify(bloecke);
    assert.ok(!/"art":"(img|html|bild)"/.test(alles), s);
  }
  // das Bild-Ausrufezeichen bleibt als Text vor dem Link stehen, es entsteht kein Bild
  assert.deepEqual(inline('![bild](https://example.org/a.png)')[0], '!');
});

test('Blöcke: Absatz, Liste, Zitat, Code', () => {
  const b = parse('Hallo\nWelt\n\n- eins\n- zwei\n\n1. a\n2. b\n\n> zitat\n\n```\ncode **roh**\n```');
  const echt = b.filter((x) => x.art !== 'leer');
  assert.deepEqual(echt.map((x) => x.art), ['absatz', 'liste', 'liste', 'zitat', 'code']);
  assert.equal(echt[1].geordnet, false);
  assert.equal(echt[2].geordnet, true);
  assert.equal(echt[1].punkte.length, 2);
  assert.equal(echt[4].text, 'code **roh**');
  assert.deepEqual(parse(''), []);
  assert.deepEqual(parse(null), []);
});

test('Geschachtelte Betonung hat eine Tiefengrenze', () => {
  const tief = '*'.repeat(1) + 'x' + '*';
  assert.ok(inline(`**${tief}**`).length > 0);
  const s = '**' + '_a_ '.repeat(50) + '**';
  assert.ok(JSON.stringify(inline(s)).length < 20_000);
});

test('Leere Zeilen bleiben als freie Zeilen erhalten', () => {
  assert.deepEqual(parse('a\n\nb').map((x) => x.art), ['absatz', 'leer', 'absatz']);
  assert.equal(parse('a\n\nb')[1].n, 1);
  assert.equal(parse('a\n\n\nb')[1].n, 2, 'zwei leere Zeilen = zwei freie Zeilen');
  assert.equal(parse('a' + '\n'.repeat(20) + 'b')[1].n, 5, 'höchstens 5');
  assert.deepEqual(parse('\n\na').map((x) => x.art), ['absatz'], 'am Anfang nichts');
  assert.deepEqual(parse('a\n\n\n').map((x) => x.art), ['absatz'], 'am Ende nichts');
  assert.deepEqual(parse('a\nb')[0].kinder, ['a\nb'], 'einfaches Enter bleibt im Absatz (wird ein Zeilenumbruch)');
});

test('Überschriften: # bis ### (mit Leerzeichen), mehr # und ohne Leerzeichen bleiben Text', () => {
  assert.deepEqual(parse('# Groß')[0], { art: 'ueberschrift', stufe: 1, kinder: ['Groß'] });
  assert.equal(parse('## Mitte')[0].stufe, 2);
  assert.equal(parse('### Klein ###')[0].kinder[0], 'Klein', 'schließende # fallen weg');
  assert.equal(parse('#### zu tief')[0].art, 'absatz');
  assert.equal(parse('#kein Leerzeichen')[0].art, 'absatz');
  assert.deepEqual(parse('Text\n## Titel\nmehr').map((x) => x.art), ['absatz', 'ueberschrift', 'absatz'], 'Überschrift beendet den Absatz');
  assert.deepEqual(parse('## **fett** Titel')[0].kinder[0], { art: 'fett', kinder: ['fett'] });
});
