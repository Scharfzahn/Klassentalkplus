// Ende-zu-Ende-Test: Ungelesen-Anzeige in der Kanalliste.
// Nur neue Nachrichten → kleiner Punkt; ungelesene Erwähnungen (@Noah, @alle von Moderation …) → roter Kreis mit Zahl.
// Start: node tests/e2e/ungelesen.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, LENA, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
const vor = (min) => new Date(Date.now() - min * 60_000).toISOString();
const satz = (kanal, von, body, min) => ({ id: `u-${kanal}-${min}`, channel_id: `c-${kanal}`, author_id: von.id, bot_slug: null, kind: 'text', body, reply_to: null, created_at: vor(min), edited_at: null, deleted_at: null, deleted_by: null });

try {
  {
    const b = daten();
    b.nachrichten.push(satz('hausaufgaben', LENA, '@Noah hast du Seite 12?', 5));
    b.nachrichten.push(satz('hausaufgaben', LENA, 'Mail an @Lena geht auch', 4)); // erwähnt nicht mich
    b.ungelesen = { 'c-allgemein': 2, 'c-hausaufgaben': 2 };
    const { ctx, page, probleme } = await oeffnen(b);
    const liste = page.getByRole('navigation', { name: 'Kanäle' });
    const link = (name) => liste.getByRole('link', { name: new RegExp(name) });

    await link('hausaufgaben').locator('.plakette').waitFor();
    assert.equal(await link('hausaufgaben').locator('.plakette').textContent(), '1', 'eine Erwähnung');
    assert.equal(await link('hausaufgaben').locator('.plakette').getAttribute('aria-label'), '1 Erwähnung, 2 ungelesen');
    assert.equal(await link('hausaufgaben').locator('.kanal__punkt').count(), 0, 'kein Punkt neben dem Kreis');
    await link('allgemein').locator('.kanal__punkt').waitFor();
    assert.equal(await link('allgemein').locator('.plakette').count(), 0, 'ohne Erwähnung kein Kreis');
    assert.equal(await link('allgemein').locator('.kanal__punkt').getAttribute('aria-label'), '2 ungelesen');
    assert.equal(await link('ankündigungen').locator('.kanal__punkt, .plakette').count(), 0, 'gelesener Kanal ohne Zeichen');
    await foto(page, 'ungelesen-liste');
    ok('Punkt = nur neue Nachrichten, roter Kreis mit Zahl = Erwähnungen');

    // live: Erwähnung in einem Kanal mit Punkt macht daraus einen Kreis; normale Nachricht zählt nicht als Erwähnung
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, body: 'ganz normal' });
    await page.waitForTimeout(300);
    assert.equal(await link('allgemein').locator('.plakette').count(), 0);
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: EMANUEL.id, body: '@alle morgen frei!' });
    await link('allgemein').locator('.plakette', { hasText: '1' }).waitFor();
    ok('Live: @alle von einem Admin wird zum roten Kreis');

    // Öffnen liest alles → Kreis und Punkt verschwinden
    await page.evaluate(() => { location.hash = '#/k/allgemein'; });
    await verlauf(page).getByText('morgen frei!').waitFor();
    await link('allgemein').locator('.plakette, .kanal__punkt').first().waitFor({ state: 'detached' });
    await page.evaluate(() => { location.hash = '#/k/hausaufgaben'; });
    await verlauf(page).getByText('hast du Seite 12?').waitFor();
    await link('hausaufgaben').locator('.plakette').waitFor({ state: 'detached' });
    ok('Kanal öffnen entfernt Punkt und Kreis');

    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  console.log('\nALLE UNGELESEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
