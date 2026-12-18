// Ende-zu-Ende-Test: Schulplaner-Knopf mit farbigem Logo, Aussehen (Modus + Farb-Theme), Zocken-Punkt (keine Dreieck-Form).
// Start: node tests/e2e/theme.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { browser, csp, daten, foto, ok, oeffnen, beenden, server } from './umgebung.mjs';

let fehler = 0;
const blatt = (page) => page.getByRole('dialog');
const kontoOeffnen = async (page) => { await page.getByRole('button', { name: 'Einstellungen', exact: true }).click(); await blatt(page).waitFor(); }; // Aussehen liegt in den Einstellungen
const html = (page, fn, arg) => page.evaluate(fn, arg);
const farbeVon = (page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primaer').trim());
const hintergrund = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

try {
  // 1) Anmelde-Seite: Knopf mit farbigem Schulplaner-Logo
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, locale: 'de-DE' });
    const page = await ctx.newPage();
    const probleme = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) probleme.push(m.text()); });
    await page.goto(`http://localhost:${server.address().port}/`);
    const knopf = page.getByRole('button', { name: /Mit Schulplaner anmelden/ });
    await knopf.waitFor();
    const logo = knopf.locator('img.btn__logo');
    await logo.waitFor();
    assert.equal(await logo.evaluate((i) => i.complete && i.naturalWidth > 0), true, 'Logo ist geladen');
    assert.match(await logo.getAttribute('src'), /schulplaner\.svg$/);
    assert.equal(await knopf.locator('svg').count(), 0, 'kein Rucksack-Symbol mehr');
    await page.waitForTimeout(900);
    await foto(page, 'login');
    await knopf.hover();
    await page.waitForTimeout(500);
    await foto(page, 'login-hover');
    assert.deepEqual(csp(probleme), []);
    ok('Anmelde-Knopf zeigt das farbige Schulplaner-Logo (Bild, keine CSP-Probleme)');
    await ctx.close();
  }

  // 2) Aussehen: Farb-Theme + Modus, bleibt nach Neuladen
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b); // System = hell
    assert.equal(await farbeVon(page), '#5865f2', 'Standard: Indigo');
    assert.equal(await hintergrund(page), 'rgb(255, 255, 255)', 'System hell');
    await kontoOeffnen(page);
    const dlg = blatt(page);
    await foto(page, 'aussehen');
    const farben = dlg.getByRole('radiogroup', { name: 'Farb-Theme' });
    assert.equal(await farben.getByRole('radio').count(), 8);
    assert.equal(await farben.getByRole('radio', { name: 'Indigo' }).getAttribute('aria-checked'), 'true');

    await farben.getByRole('radio', { name: 'Grün' }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.farbe), 'gruen');
    assert.equal(await farbeVon(page), '#17804d');
    assert.equal(await page.evaluate(() => localStorage.getItem('kf_farbe')), 'gruen');
    assert.equal(await farben.getByRole('radio', { name: 'Grün' }).getAttribute('aria-checked'), 'true');
    assert.equal(await farben.getByRole('radio', { name: 'Indigo' }).getAttribute('aria-checked'), 'false');
    await foto(page, 'aussehen-gruen');

    // Pfeiltasten wechseln die Farbe
    await farben.getByRole('radio', { name: 'Grün' }).focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.farbe), 'orange');
    ok('Farb-Theme: wählen (Klick und Pfeiltasten), Variable --primaer wechselt, wird gespeichert');

    // Modus
    const modus = dlg.getByRole('radiogroup', { name: 'Modus' });
    assert.equal(await modus.getByRole('radio', { name: 'System' }).getAttribute('aria-checked'), 'true');
    await modus.getByRole('radio', { name: 'Dunkel' }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.modus), 'dunkel');
    await page.waitForTimeout(500);
    assert.equal(await hintergrund(page), 'rgb(49, 51, 56)', 'dunkel erzwungen, obwohl das System hell ist');
    assert.equal(await page.evaluate(() => document.querySelector('meta[name=theme-color]').content), '#2b2d31');
    await foto(page, 'aussehen-dunkel-orange');
    await modus.getByRole('radio', { name: 'Hell' }).click();
    await page.waitForTimeout(500);
    assert.equal(await hintergrund(page), 'rgb(255, 255, 255)');
    ok('Modus: Dunkel/Hell erzwingbar, unabhängig vom System');

    // Neu laden: bleibt, ohne Aufblitzen (data-Attribute stehen schon vor dem Modul-Start)
    await modus.getByRole('radio', { name: 'Dunkel' }).click();
    await page.reload();
    await page.getByRole('navigation', { name: 'Kanäle' }).waitFor();
    assert.equal(await page.evaluate(() => [document.documentElement.dataset.modus, document.documentElement.dataset.farbe].join()), 'dunkel,orange');
    assert.equal(await farbeVon(page), '#bf5309');
    ok('Auswahl bleibt nach dem Neuladen');

    // Wieder auf System: Attribute weg
    await kontoOeffnen(page);
    await blatt(page).getByRole('radio', { name: 'System' }).click();
    await blatt(page).getByRole('radio', { name: 'Indigo' }).click();
    assert.equal(await page.evaluate(() => Object.keys(document.documentElement.dataset).join()), '');
    assert.equal(await page.evaluate(() => [localStorage.getItem('kf_modus'), localStorage.getItem('kf_farbe')].join()), ',indigo');
    assert.deepEqual(csp(probleme), []);
    ok('Zurück auf System/Indigo setzt alles zurück');
    await ctx.close();
  }

  // 3) System dunkel + "Hell" erzwingen
  {
    const { ctx, page } = await oeffnen(daten(), { dunkel: true });
    assert.equal(await hintergrund(page), 'rgb(49, 51, 56)');
    await kontoOeffnen(page);
    await blatt(page).getByRole('radio', { name: 'Hell' }).click();
    await page.waitForTimeout(500);
    assert.equal(await hintergrund(page), 'rgb(255, 255, 255)', '"Hell" gewinnt gegen ein dunkles System');
    ok('System dunkel, aber "Hell" gewählt → hell');
    await ctx.close();
  }

  // 4) Zocken: Pille statt Dreieck, mit sauberem Rand; Ankündigungs-Symbol
  {
    const { ctx, page } = await oeffnen(daten());
    await page.getByRole('button', { name: 'Mein Konto' }).click(); // Status liegt im Konto-Blatt
    await blatt(page).getByRole('radio', { name: 'Zocken' }).click();
    await blatt(page).getByRole('radio', { name: 'Zocken', checked: true }).waitFor();
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });
    const punkt = page.locator('.nutzer .statuspunkt');
    await page.waitForFunction(() => document.querySelector('.nutzer .statuspunkt')?.dataset.status === 'gaming');
    const st = await punkt.evaluate((n) => { const c = getComputedStyle(n); return { clip: c.clipPath, radius: c.borderTopLeftRadius, w: parseFloat(c.width), h: parseFloat(c.height), schatten: c.boxShadow }; });
    assert.equal(st.clip, 'none', 'kein Dreieck (clip-path)');
    assert.ok(st.w > st.h, `Pille: breiter als hoch (${st.w}×${st.h})`);
    assert.notEqual(st.schatten, 'none', 'hat den Rand (Halo) wie die anderen Punkte');
    await foto(page, 'zocken');
    ok('Zocken: Pillen-Form mit Rand, kein Dreieck');

    await page.getByRole('link', { name: /ankündigungen/ }).click();
    await page.locator('.anfang__symbol .ico--megafon').waitFor();
    await foto(page, 'ankuendigungen');
    ok('Ankündigungs-Symbol sichtbar');
    await ctx.close();
  }
} catch (e) {
  fehler = 1;
  console.error(e);
}
await beenden(fehler);
