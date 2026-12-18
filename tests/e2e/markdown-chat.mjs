// Ende-zu-Ende-Test: Markdown in normalen Chat-Nachrichten (Überschriften, fett, Listen, Links) mit hervorgehobenen @Erwähnungen.
// Start: node tests/e2e/markdown-chat.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

let fehler = 0;
try {
  const b = daten();
  const text = [
    '## So bekommst du Aura', '', '**Aura ist die Währung.** Mehr bei https://example.org/aura, siehe @Emanuel!', '',
    '### Danke bekommen', '- Schreib „danke“ als **Antwort**', '- Oder erwähne mit **@Emanuel**', '', '<b>roh</b> bleibt Text',
  ].join('\n');
  b.nachrichten.push({ id: 'm-md', channel_id: 'c-allgemein', author_id: EMANUEL.id, kind: 'text', body: text, reply_to: null, created_at: new Date(Date.now() - 5000).toISOString(), edited_at: null, deleted_at: null, payload: null });
  const { ctx, page, probleme } = await oeffnen(b, { breit: true });
  await page.getByRole('link', { name: /allgemein/ }).click();
  const blase = page.locator('.blase__text', { hasText: 'So bekommst du Aura' });
  await blase.waitFor();
  assert.equal(await blase.locator('.markdown__ueberschrift--2').textContent(), 'So bekommst du Aura');
  assert.equal(await blase.locator('.markdown__ueberschrift--3').textContent(), 'Danke bekommen');
  assert.equal(await blase.locator('strong').first().textContent(), 'Aura ist die Währung.');
  assert.equal(await blase.locator('li').count(), 2, 'zwei Listenpunkte');
  assert.equal(await blase.locator('a.link').getAttribute('href'), 'https://example.org/aura', 'Link bleibt anklickbar');
  assert.ok((await blase.locator('.erwaehnung').count()) >= 2, '@Emanuel bleibt hervorgehoben (im Text und in fett)');
  const roh = await blase.textContent();
  assert.ok(!/\*\*|^##|\n- /.test(roh), `kein rohes Markdown mehr: ${roh.slice(0, 80)}`);
  assert.match(roh, /<b>roh<\/b>/, 'rohes HTML bleibt sichtbarer Text');
  assert.equal(await blase.locator('b, script').count(), 0);
  // normale Nachricht ohne Markdown bleibt unverändert
  await page.locator('.blase__text', { hasText: 'Seite 42, Aufgabe 3 bis 5' }).waitFor();
  await foto(page, 'markdown-chat');
  ok('Chat: Überschriften, fett, Listen, Link und @Erwähnung werden richtig dargestellt');
  assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
  await ctx.close();
  console.log('\nALLE MARKDOWN-CHAT-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
