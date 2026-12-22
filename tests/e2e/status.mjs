// Ende-zu-Ende-Test: Status (Presence, manuell gewählter Status, Mitgliederliste, Punkte am Avatar).
// Presence läuft im nachgebauten Realtime (Phoenix v2: presence_state / presence_diff, track / untrack).
// Start: node tests/e2e/status.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, LENA, NOAH, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
const warteBis = async (fn, text, ms = 8000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};
const punkt = (page, id) => page.locator(`.statuspunkt[data-status-id="${id}"]`).first();
const mitglied = (page, name) => page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${name}`) });
const knopfWer = (page) => page.getByRole('button', { name: 'Mitglieder anzeigen' });

try {
  // 1) Presence: ich melde mich an, andere kommen und gehen – alles flüchtig
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    await warteBis(() => b.praesenzSchluessel().includes(NOAH.id), 'meine Presence (track) kam an');
    const spur = b.aufrufe.track.find((t) => t.art === 'track');
    assert.deepEqual(spur.payload, { da: true }, 'Presence enthält nichts außer "da"');
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    assert.equal(await punkt(page, NOAH.id).getAttribute('data-status'), 'online', 'ich selbst bin online');

    // Lena ist (noch) nicht da
    assert.equal(await v.locator(`.statuspunkt[data-status-id="${LENA.id}"]`).first().getAttribute('data-status'), 'offline');
    await knopfWer(page).click();
    await page.getByRole('dialog').getByRole('heading', { name: 'Mitglieder', exact: true }).waitFor();
    await mitglied(page, 'Noah \\(du\\), Online').waitFor();
    await mitglied(page, 'Lena, Offline').waitFor();
    await mitglied(page, 'Emanuel, Offline').waitFor();
    const gruppen = page.getByRole('dialog').getByRole('region');
    assert.deepEqual(await gruppen.evaluateAll((l) => l.map((x) => x.getAttribute('aria-label'))), ['Admins, 1', 'Mitglieder, 2'], 'nach Rolle gruppiert, nicht nach Online');
    await foto(page, 'status-mitglieder');

    // Lena und Emanuel kommen live dazu (offenes Blatt führt sich nach)
    b.fremdOnline(LENA.id);
    await mitglied(page, 'Lena, Online').waitFor();
    b.fremdOnline(EMANUEL.id);
    await mitglied(page, 'Emanuel, Online').waitFor();
    assert.equal(await page.getByRole('dialog').locator('.mitglied:not(.mitglied--aus)').count(), 3, 'alle drei sind online');
    assert.equal(await page.getByRole('dialog').locator('.mitglieder__gruppe').first().locator('.mitglied__knopf').first().getAttribute('aria-label'), 'Emanuel, Online, Admin, Profil öffnen', 'Admin steht oben');
    b.fremdOffline(LENA.id);
    await mitglied(page, 'Lena, Offline').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    assert.equal((await knopfWer(page).innerText()).trim().replace(/\s+/g, ' '), '2', 'Zähler am Knopf: Noah + Emanuel');
    // Punkt im Verlauf folgt der Presence ohne Neuzeichnen
    const lenaPunkt = v.locator(`.statuspunkt[data-status-id="${LENA.id}"]`).first();
    b.fremdOnline(LENA.id);
    await warteBis(async () => (await lenaPunkt.getAttribute('data-status')) === 'online', 'Lenas Punkt wird grün');
    b.fremdOffline(LENA.id);
    await warteBis(async () => (await lenaPunkt.getAttribute('data-status')) === 'offline', 'Lenas Punkt wird hohl');
    // Datenschutz: nichts davon wurde in der Datenbank gespeichert
    assert.deepEqual(b.aufrufe.profil, [], 'Presence schreibt nie in profiles');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Presence: track/Sync, Mitgliederliste live, Punkte folgen, nichts gespeichert');
    await ctx.close();
  }

  // 2) Manueller Status überschreibt Presence; "Unsichtbar" meldet sich wirklich ab
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    await warteBis(() => b.praesenzSchluessel().includes(NOAH.id), 'Presence da');
    const kopfPunkt = page.locator('.nutzer .statuspunkt');
    assert.equal(await kopfPunkt.getAttribute('data-status'), 'online');
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    const konto = page.getByRole('dialog');
    assert.equal(await konto.getByRole('radio', { name: 'Online (automatisch)' }).getAttribute('aria-checked'), 'true');
    assert.equal(await konto.getByRole('radiogroup', { name: 'Mein Status' }).getByRole('radio').count(), 6);

    await konto.getByRole('radio', { name: 'Zocken' }).click();
    await konto.getByRole('radio', { name: 'Zocken', checked: true }).waitFor();
    assert.deepEqual(b.aufrufe.profil.at(-1), { filter: { id: `eq.${NOAH.id}` }, daten: { status_manual: 'gaming' } });
    assert.equal(await kopfPunkt.getAttribute('data-status'), 'gaming', 'manuell überschreibt Presence');
    assert.ok(b.praesenzSchluessel().includes(NOAH.id), 'bei "Zocken" bleibe ich per Presence da');

    await konto.getByRole('radio', { name: 'Unsichtbar' }).click();
    await konto.getByRole('radio', { name: 'Unsichtbar', checked: true }).waitFor();
    assert.deepEqual(b.aufrufe.profil.at(-1).daten, { status_manual: 'offline' });
    await warteBis(() => !b.praesenzSchluessel().includes(NOAH.id), '"Unsichtbar" ruft untrack auf');
    assert.equal(await kopfPunkt.getAttribute('data-status'), 'offline');
    await foto(page, 'status-konto');

    await konto.getByRole('radio', { name: 'Online (automatisch)' }).click();
    await konto.getByRole('radio', { name: 'Online (automatisch)', checked: true }).waitFor();
    assert.deepEqual(b.aufrufe.profil.at(-1).daten, { status_manual: null });
    await warteBis(() => b.praesenzSchluessel().includes(NOAH.id), 'wieder sichtbar (track)');
    assert.equal(await kopfPunkt.getAttribute('data-status'), 'online');

    // Fehler: freundliche Meldung, Auswahl bleibt wie sie war
    b.profilFehler = true;
    await konto.getByRole('radio', { name: 'Lernen' }).click();
    await page.getByRole('alert').filter({ hasText: 'Speichern hat nicht geklappt.' }).waitFor();
    assert.equal(await konto.getByRole('radio', { name: 'Online (automatisch)' }).getAttribute('aria-checked'), 'true');
    assert.equal(await kopfPunkt.getAttribute('data-status'), 'online');
    ok('Manueller Status: setzt status_manual, überschreibt Presence, "Unsichtbar" = untrack, Fehlerfall');
    await ctx.close();
  }

  // 3) Status anderer ändert sich live (Realtime auf profiles) – manuell gewinnt auch ohne Presence
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    const lena = v.locator(`.statuspunkt[data-status-id="${LENA.id}"]`).first();
    // Nicht verbunden = Offline, auch mit „Bitte nicht stören“; erst wenn Lena da ist, ersetzt ihre Wahl das „Online“
    b.profilAendern(LENA.id, { status_manual: 'dnd' });
    await page.waitForTimeout(300);
    assert.equal(await lena.getAttribute('data-status'), 'offline', 'DND ohne Verbindung bleibt Offline');
    b.fremdOnline(LENA.id);
    await warteBis(async () => (await lena.getAttribute('data-status')) === 'dnd', 'Lena: Bitte nicht stören');
    b.profilAendern(LENA.id, { status_manual: 'studying' });
    await warteBis(async () => (await lena.getAttribute('data-status')) === 'studying', 'Lena: Lernen');
    await knopfWer(page).click();
    await mitglied(page, 'Lena, Lernen').waitFor();
    assert.equal(await page.getByRole('dialog').locator('.mitglied:not(.mitglied--aus)').filter({ hasText: 'Lena' }).count(), 1, 'verbunden + Wahl zählt als "da"');
    b.profilAendern(LENA.id, { status_manual: 'offline' }); // unsichtbar trotz Presence
    await mitglied(page, 'Lena, Offline').waitFor();
    b.profilAendern(LENA.id, { status_manual: 'gaming' });
    await mitglied(page, 'Lena, Zocken').waitFor();
    ok('Status anderer: live per profiles, Wahl ersetzt nur „Online“, nicht verbunden = Offline, Unsichtbar zählt als offline');
    await ctx.close();
  }

  // 4) Verbindungsabbruch: Presence meldet sich von selbst neu an, Chat läuft weiter
  {
    const b = daten();
    const { ctx, page } = await oeffnen(b);
    await warteBis(() => b.praesenzSchluessel().includes(NOAH.id), 'Presence da');
    await page.getByRole('link', { name: /allgemein/ }).click();
    const v = verlauf(page);
    await v.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    b.trennen();
    await warteBis(() => !b.praesenzSchluessel().includes(NOAH.id), 'Server sieht mich als weg');
    await warteBis(() => b.praesenzSchluessel().includes(NOAH.id), 'nach dem Wiederverbinden wieder da (track)', 20000);
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, body: 'Wieder da?' });
    await v.getByText('Wieder da?').waitFor();
    ok('Verbindungsabbruch: Presence verbindet und meldet sich neu an, Nachrichten kommen weiter live');
    await ctx.close();
  }

  // 5) Verwaltung > Personen: Punkt und Status im Namen der Zeile (als Admin)
  {
    const b = daten(EMANUEL);
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('button', { name: 'Verwaltung' }).click();
    const v = page.locator('.blatt--hoch');
    const zeile = v.getByRole('button', { name: /^Lena, Mitglied/ });
    await zeile.waitFor();
    assert.match(await zeile.getAttribute('aria-label'), /, Offline$/);
    b.fremdOnline(LENA.id);
    await warteBis(async () => /, Online$/.test(await zeile.getAttribute('aria-label') ?? '') || (await zeile.locator('.statuspunkt').getAttribute('data-status')) === 'online', 'Zeile zeigt online');
    assert.equal(await zeile.locator('.statuspunkt').getAttribute('data-status'), 'online');
    ok('Verwaltung > Personen: Statuspunkt, Status im Namen');
    await ctx.close();
  }

  // 6) Dunkelmodus und breite Ansicht (Bildschirmfotos zum Prüfen von Design und Kontrast)
  {
    const b = daten();
    b.leute.find((p) => p.id === LENA.id).status_manual = 'dnd';
    const { ctx, page, probleme } = await oeffnen(b, { dunkel: true, breit: true });
    await warteBis(() => b.praesenzSchluessel().includes(NOAH.id), 'Presence da');
    b.fremdOnline(EMANUEL.id);
    await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    await knopfWer(page).click();
    await mitglied(page, 'Emanuel, Online').waitFor();
    await foto(page, 'status-breit-dunkel');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.getByRole('radio', { name: 'Lernen' }).click();
    await page.getByRole('radio', { name: 'Lernen', checked: true }).waitFor();
    await foto(page, 'status-konto-breit-dunkel');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Dunkelmodus und breite Ansicht');
    await ctx.close();
  }
  console.log('\nALLE STATUS-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
