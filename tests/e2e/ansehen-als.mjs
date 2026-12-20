// Ende-zu-Ende-Test: „Ansehen als“ (Auge) für die ganze App. Admins sehen die App wie Moderation oder Mitglied, Moderation wie ein Mitglied:
// Kanäle nach Leserecht gefiltert, Schloss „nur lesen“ pro Kanal, Eingabefeld gesperrt, Verwaltungsknopf weg, zurück per Banner.
// Nur Anzeige: die Datenbank prüft weiter mit der echten Rolle. Das Auge im Shop schaltet dieselbe Ansicht um.
// Start: node tests/e2e/ansehen-als.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, KANAL, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const mitKanaelen = (b) => {
  b.kanaele.push(
    KANAL('lehrerzimmer', 4, { min_read_role: 'moderator', min_write_role: 'moderator' }),
    KANAL('geheim', 5, { min_read_role: 'admin', min_write_role: 'admin' }),
    KANAL('regeln', 6, { min_write_role: 'moderator' }), // alle lesen, nur Moderation schreibt
  );
  return b;
};
const kanalNamen = (page) => page.locator('a.kanal .kanal__name').allTextContents();
/** Eintrag im „Ansehen als“-Blatt wählen (das zuletzt geöffnete Blatt; ein altes kann noch ausblenden). */
const wahl = (page, text) => page.locator('.blatt').last().getByRole('button', { name: text, exact: true }).click();
const recht = (page, name) => page.locator('a.kanal', { hasText: name }).locator('.kanal__recht');

let fehler = 0;
try {
  // 1) Admin → Mitglied → zurück
  {
    const b = mitKanaelen(daten(EMANUEL));
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    const auge = page.getByRole('button', { name: 'Ansehen als' });
    await auge.waitFor();
    await page.getByRole('link', { name: /geheim/ }).waitFor();
    assert.deepEqual((await kanalNamen(page)).sort(), ['allgemein', 'ankündigungen', 'geheim', 'hausaufgaben', 'lehrerzimmer', 'regeln'], 'Admin sieht alle Kanäle');
    assert.equal(await page.locator('.kanal__recht').count(), 0, 'ohne Ansicht keine Schlösser');
    assert.equal(await page.getByRole('button', { name: 'Verwaltung' }).count(), 1, 'Verwaltungsknopf da');
    await foto(page, 'ansehen-admin');

    await auge.click();
    await wahl(page, 'Mitglied');
    await page.getByText(/Du siehst die App als Mitglied/).waitFor();
    assert.equal(await auge.getAttribute('aria-pressed'), 'true');
    assert.deepEqual((await kanalNamen(page)).sort(), ['allgemein', 'ankündigungen', 'hausaufgaben', 'regeln'], 'Kanäle nach Leserecht gefiltert');
    assert.equal(await page.getByRole('button', { name: 'Verwaltung' }).count(), 0, 'Verwaltungsknopf weg');
    assert.match(await recht(page, 'allgemein').innerText(), /schreiben/);
    assert.match(await recht(page, 'allgemein').getAttribute('aria-label'), /Schreiben erlaubt/);
    assert.match(await recht(page, 'ankündigungen').innerText(), /nur lesen/);
    assert.match(await recht(page, 'ankündigungen').getAttribute('aria-label'), /nur Admins/);
    assert.match(await recht(page, 'regeln').getAttribute('aria-label'), /nur Moderation und Admins/);
    await foto(page, 'ansehen-mitglied');
    ok('Admin → Mitglied: Kanäle nach Leserecht gefiltert, Schlösser „nur lesen“, Verwaltungsknopf weg, Hinweisleiste');

    // Eingabefeld: schreibbar in #allgemein, gesperrt in den Ankündigungen und in #regeln
    await page.getByRole('link', { name: /allgemein/ }).click();
    await page.getByRole('textbox', { name: /Nachricht/ }).waitFor();
    await page.getByRole('link', { name: /ankündigungen/ }).click();
    await page.getByText('Hier schreiben nur Admins.').waitFor();
    assert.equal(await page.getByRole('textbox', { name: /Nachricht/ }).count(), 0, 'kein Eingabefeld in den Ankündigungen');
    await page.getByRole('link', { name: /regeln/ }).click();
    await page.getByText('Hier schreibt nur die Moderation.').waitFor();
    ok('Mitglied-Ansicht: Eingabefeld in #allgemein da, in Ankündigungen und #regeln gesperrt');

    // Als Moderation: Lehrerzimmer sichtbar, Geheim nicht, Verwaltung da, in #regeln darf man schreiben, in den Ankündigungen nicht
    await auge.click();
    await wahl(page, 'Moderation');
    await page.getByText(/Du siehst die App als Moderation/).waitFor();
    assert.deepEqual((await kanalNamen(page)).sort(), ['allgemein', 'ankündigungen', 'hausaufgaben', 'lehrerzimmer', 'regeln']);
    await page.getByRole('button', { name: 'Verwaltung' }).waitFor();
    await page.getByRole('textbox', { name: /Nachricht/ }).waitFor(); // #regeln: Moderation schreibt
    assert.match(await recht(page, 'lehrerzimmer').innerText(), /schreiben/);
    assert.match(await recht(page, 'ankündigungen').innerText(), /nur lesen/);
    ok('Admin → Moderation: Lehrerzimmer sichtbar, Geheim nicht, Verwaltung da, #regeln schreibbar');

    // Offenen Kanal, den die Ansicht nicht lesen darf: Hinweis und zurück zur Liste
    await page.getByRole('link', { name: /lehrerzimmer/ }).click();
    await page.getByRole('textbox', { name: /Nachricht/ }).waitFor();
    await auge.click();
    await wahl(page, 'Mitglied');
    await page.getByText('Dieser Kanal ist nicht mehr verfügbar.').waitFor();
    await page.waitForFunction(() => !location.hash.includes('lehrerzimmer'));
    ok('Offener Kanal ohne Leserecht in der gewählten Ansicht: Hinweis, zurück zur Liste');

    // Das Auge im Shop schaltet dieselbe Ansicht (jetzt: Mitglied) um
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByText(/Ansicht als Mitglied \(gilt für die ganze App\)/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Hinzufügen' }).count(), 0, 'Shop: „+“ weg in der Mitglieder-Ansicht');
    await page.keyboard.press('Escape');
    await page.locator('.schleier').waitFor({ state: 'detached' });
    ok('Shop folgt der globalen Ansicht (Hinweis, „+“ weg) und bleibt nach dem Schließen erhalten');

    // Zurück über die Hinweisleiste
    await page.locator('.ansicht-banner').getByRole('button', { name: 'Zurück' }).click();
    await page.getByRole('link', { name: /geheim/ }).waitFor();
    assert.equal(await page.locator('.ansicht-banner').isHidden(), true, 'Hinweisleiste weg');
    assert.equal(await auge.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('.kanal__recht').count(), 0, 'Schlösser weg');
    await page.getByRole('button', { name: 'Verwaltung' }).waitFor();
    // Das Auge-Menü „Admin (normale Ansicht)“ geht auch
    await auge.click();
    await wahl(page, 'Mitglied');
    await page.getByText(/Du siehst die App als Mitglied/).waitFor();
    await auge.click();
    await wahl(page, 'Admin (normale Ansicht)');
    await page.getByRole('link', { name: /geheim/ }).waitFor();
    ok('Zurück: Hinweisleiste „Zurück“ und Menüpunkt „Admin (normale Ansicht)“ stellen alles wieder her');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // 2) Moderation: Auge schaltet direkt zwischen Moderation und Mitglied (kein Menü), sieht keine Admin-Kanäle
  {
    const b = mitKanaelen(daten(EMANUEL));
    b.ich.role = 'moderator'; // dieselbe Person als Moderation
    const { ctx, page } = await oeffnen(b, { breit: true });
    const auge = page.getByRole('button', { name: 'Ansehen als' });
    await auge.waitFor();
    assert.equal((await kanalNamen(page)).includes('geheim'), false, 'Moderation sieht keinen Admin-Kanal');
    await page.getByRole('link', { name: /lehrerzimmer/ }).waitFor();
    await auge.click();
    await page.getByText(/Du siehst die App als Mitglied/).waitFor();
    assert.equal((await kanalNamen(page)).includes('lehrerzimmer'), false);
    assert.equal(await page.getByRole('button', { name: 'Verwaltung' }).count(), 0);
    await auge.click();
    await page.getByRole('link', { name: /lehrerzimmer/ }).waitFor();
    assert.equal(await page.locator('.ansicht-banner').isHidden(), true);
    ok('Moderation: das Auge wechselt direkt zwischen Moderation und Mitglied');
    await ctx.close();
  }
  // 3) Mitglied: kein Auge, keine Schlösser
  {
    const b = mitKanaelen(daten());
    const { ctx, page } = await oeffnen(b, { breit: true });
    await page.getByRole('link', { name: /allgemein/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Ansehen als' }).count(), 0, 'Mitglieder haben das Auge nicht');
    assert.equal(await page.locator('.kanal__recht').count(), 0);
    ok('Mitglied: kein Auge, keine Schlösser');
    await ctx.close();
  }
  console.log('\nALLE ANSEHEN-ALS-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 9).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
