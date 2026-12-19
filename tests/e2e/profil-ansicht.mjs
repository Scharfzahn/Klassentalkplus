// Ende-zu-Ende-Test: Profil aus der Mitgliederliste öffnen, Bio (Markdown) bearbeiten, Badges, Rollenfarben.
// Start: node tests/e2e/profil-ansicht.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, LENA, NOAH, daten, foto, ok, oeffnen, beenden, csp } from './umgebung.mjs';

let fehler = 0;
const badges = () => [
  { key: 'helfer', name: 'Helfer', description: 'Hilft anderen gern.', icon: 'herz', color: 'rot', position: 2 },
  { key: 'klassensprecher', name: 'Klassensprecher', description: 'Spricht für die Klasse.', icon: 'megafon', color: 'primaer', position: 1 },
];
const dlg = (page) => page.getByRole('dialog');
const kanal = async (page) => { await page.getByRole('link', { name: /allgemein/ }).click(); await page.locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor(); };
const rgb = (page, loc) => loc.evaluate((n) => getComputedStyle(n).color);

try {
  // 1) Mitglied: Liste → Profil, Bio fremder Personen, Badges sichtbar, Rollenfarben
  {
    const b = daten();
    b.badges = badges();
    b.profilBadges = [{ profile_id: LENA.id, badge_key: 'helfer' }];
    b.leute.find((p) => p.id === LENA.id).bio = 'Ich mag **Mathe**\n\n- Lesen\n- Laufen\n\n[Link](https://example.org) <b>roh</b> [böse](javascript:alert(1))';
    const { page, probleme } = await oeffnen(b);
    await kanal(page);
    await page.getByRole('button', { name: 'Mitglieder anzeigen' }).click();
    await dlg(page).waitFor();
    // Gruppen: Admins, Mitglieder
    const titel = await dlg(page).locator('.mitglieder__titel').allTextContents();
    assert.deepEqual(titel.map((t) => t.split(' – ')[0]), ['Admins', 'Mitglieder']);
    // Farben: Admin rot, Mitglieder bunt (nicht rot/grün gleich Admin/Mod)
    const emanuel = dlg(page).getByRole('button', { name: /^Emanuel/ });
    const rot = await rgb(page, emanuel.locator('strong'));
    assert.match(rot, /^rgb\((19\d|2\d\d), \d{1,2}, \d{1,2}\)$|^rgb\(2\d\d, 1\d\d, 1\d\d\)$/, `Admin ist rot: ${rot}`);
    const lenaName = await rgb(page, dlg(page).getByRole('button', { name: /^Lena/ }).locator('strong'));
    assert.notEqual(lenaName, rot, 'Mitglied ist nicht rot');
    ok('Mitgliederliste: Admins/Mitglieder gruppiert, Admin rot, andere bunt');

    await dlg(page).getByRole('button', { name: /^Lena/ }).click();
    await page.getByRole('heading', { name: 'Profil von Lena' }).waitFor({ state: 'attached' });
    const prof = dlg(page).last();
    await prof.getByText('Helfer').first().waitFor();
    assert.equal(await prof.locator('.markdown strong').textContent(), 'Mathe');
    assert.equal(await prof.locator('.markdown li').count(), 2);
    const links = prof.locator('.markdown a');
    assert.equal(await links.count(), 1, 'nur der sichere Link wird ein Link');
    assert.equal(await links.getAttribute('href'), 'https://example.org/');
    assert.equal(await links.getAttribute('rel'), 'noopener noreferrer nofollow');
    assert.equal(await prof.locator('.markdown b, .markdown script, .markdown img').count(), 0, 'kein rohes HTML');
    assert.match(await prof.locator('.markdown').textContent(), /<b>roh<\/b>/, 'rohes HTML bleibt sichtbarer Text');
    assert.equal(await prof.getByRole('button', { name: /Badges vergeben/ }).count(), 0);
    assert.equal(await prof.locator('textarea').count(), 0, 'fremde Bio nicht bearbeitbar');
    await foto(page, 'profil-ansicht-fremd');
    ok('Fremdes Profil: Badge, Markdown sicher gerendert, nicht bearbeitbar');
    await page.keyboard.press('Escape');
    assert.deepEqual(probleme.filter((t) => !/favicon|Failed to load resource.*404/i.test(t)), []); // 404 = Tabellen, die die Attrappe nicht kennt (aura_belohnungen, shop_kategorien …); die App behandelt sie als „Migration fehlt“
    assert.deepEqual(csp(probleme), []);
  }

  // 2) Eigene Bio: bearbeiten, Vorschau, Zähler, Speichern; Moderation grün
  {
    const b = daten();
    b.badges = badges();
    b.leute.find((p) => p.id === LENA.id).role = 'moderator';
    const { page } = await oeffnen(b);
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    assert.equal(await dlg(page).locator('textarea').count(), 0, 'zuerst nur die Bio, kein Markdown-Feld');
    await dlg(page).getByText('Noch keine Bio.').waitFor();
    await dlg(page).getByRole('button', { name: 'Bio bearbeiten' }).click();
    const feld = dlg(page).getByLabel('Meine Bio bearbeiten');
    await feld.fill('Hallo **Welt**');
    assert.equal(await dlg(page).locator('.bio__vorschau strong').textContent(), 'Welt');
    assert.match(await dlg(page).locator('.bio__zaehler').textContent(), /^14 \/ 600$/);
    assert.equal(await feld.getAttribute('maxlength'), '600');
    await dlg(page).getByRole('button', { name: 'Bio speichern' }).click();
    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Bio gespeichert'));
    assert.equal(b.leute.find((p) => p.id === NOAH.id).bio, 'Hallo **Welt**');
    assert.equal(b.aufrufe.profil.at(-1).daten.bio, 'Hallo **Welt**');
    await foto(page, 'profil-bio-bearbeiten');
    await dlg(page).getByRole('button', { name: 'Bio bearbeiten' }).waitFor();
    assert.equal(await dlg(page).locator('textarea').count(), 0, 'nach dem Speichern wieder nur die Bio');
    assert.equal(await dlg(page).locator('.bio strong').textContent(), 'Welt', 'gerenderte Bio sichtbar');
    // Code antippen kopiert ihn
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await dlg(page).getByRole('button', { name: 'Bio bearbeiten' }).click();
    await dlg(page).getByLabel('Meine Bio bearbeiten').fill('Mein Code: `npm test` und\n\n```\nzeile 1\nzeile 2\n```');
    await dlg(page).getByRole('button', { name: 'Bio speichern' }).click();
    await dlg(page).getByRole('button', { name: 'Bio bearbeiten' }).waitFor();
    const codes = dlg(page).locator('.bio .code-kopieren');
    assert.equal(await codes.count(), 2);
    await codes.first().click();
    await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Kopiert')));
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'npm test', 'Inline-Code kopiert');
    await codes.nth(1).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => navigator.clipboard.readText().then((t) => t === 'zeile 1\nzeile 2'));
    ok('Code antippen kopiert (Inline und Block, auch per Tastatur)');
    // Enter bleibt sichtbar: einfaches Enter = neue Zeile, leere Zeile = freie Zeile
    await dlg(page).getByRole('button', { name: 'Bio bearbeiten' }).click();
    await dlg(page).getByLabel('Meine Bio bearbeiten').fill('eins\nzwei\n\ndrei');
    await dlg(page).getByRole('button', { name: 'Bio speichern' }).click();
    await dlg(page).getByRole('button', { name: 'Bio bearbeiten' }).waitFor();
    assert.equal(await dlg(page).locator('.bio .markdown br').count(), 1, 'einfaches Enter = Zeilenumbruch');
    assert.equal(await dlg(page).locator('.bio .markdown__leer').count(), 1, 'leere Zeile = freie Zeile');
    const hoehe = await dlg(page).locator('.bio .markdown__leer').evaluate((n) => n.getBoundingClientRect().height);
    assert.ok(hoehe > 15, `freie Zeile hat Höhe (${hoehe})`);
    ok('Enter: neue Zeile und freie Zeile bleiben sichtbar');
    await dlg(page).getByRole('button', { name: 'Bio bearbeiten' }).click();
    await dlg(page).getByLabel('Meine Bio bearbeiten').fill('Hallo **Welt**');
    await dlg(page).getByRole('button', { name: 'Bio speichern' }).click();
    await dlg(page).getByRole('button', { name: 'Bio bearbeiten' }).waitFor();
    await dlg(page).getByRole('button', { name: 'Bio bearbeiten' }).click();
    assert.equal(await dlg(page).getByLabel('Meine Bio bearbeiten').inputValue(), 'Hallo **Welt**', 'Markdown-Text im Editor');
    await dlg(page).getByRole('button', { name: 'Abbrechen' }).click();
    assert.equal(await dlg(page).locator('textarea').count(), 0);
    ok('Eigene Bio: erst nur Text, „Bio bearbeiten“ zeigt Markdown, Vorschau, Zähler, Speichern, Abbrechen');
    await page.keyboard.press('Escape');

    // Namen im Chat: Moderation grün, Admin rot, Name öffnet das Profil
    await kanal(page);
    const lenaKnopf = page.locator('.blase__name', { hasText: 'Lena' }).first();
    await lenaKnopf.waitFor();
    const gruen = await rgb(page, lenaKnopf);
    const mod = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--rolle-mod').trim());
    assert.ok(/^rgb\(26, 127, 69\)$/.test(gruen) && mod === '#1a7f45', `Moderation ist grün: ${gruen}`);
    await lenaKnopf.click();
    await dlg(page).getByRole('heading', { name: 'Profil von Lena', includeHidden: true }).waitFor({ state: 'attached' });
    ok('Chat: Moderation grün, Name öffnet Profil');
    await page.keyboard.press('Escape');
  }

  // 3) Admin vergibt und entzieht Badges
  {
    const b = daten(EMANUEL);
    b.badges = badges();
    const { page } = await oeffnen(b);
    await kanal(page);
    await page.getByRole('button', { name: 'Mitglieder anzeigen' }).click();
    await dlg(page).getByRole('button', { name: /^Lena/ }).click();
    const prof = dlg(page).last();
    const knopf = prof.locator('button[data-badge="helfer"]');
    await knopf.waitFor();
    assert.equal(await knopf.getAttribute('aria-pressed'), 'false');
    await knopf.click();
    await prof.locator('button[data-badge="helfer"][aria-pressed="true"]').waitFor();
    assert.deepEqual(b.aufrufe.badge.at(-1), { art: 'give', target: LENA.id, badge: 'helfer' });
    await foto(page, 'profil-badges-admin');
    await prof.locator('button[data-badge="helfer"][aria-pressed="true"]').click();
    await prof.locator('button[data-badge="helfer"][aria-pressed="false"]').waitFor();
    assert.equal(b.aufrufe.badge.at(-1).art, 'take');
    ok('Admin vergibt und entzieht ein Badge');
    assert.equal(await prof.getByRole('button', { name: 'Rolle und Stummschalten …' }).count(), 1);
  }

  // 4) Migration 0012 fehlt noch: App läuft ohne Badges weiter
  {
    const b = daten();
    const { page } = await oeffnen(b);
    await kanal(page);
    await page.getByRole('button', { name: 'Mitglieder anzeigen' }).click();
    await dlg(page).getByRole('button', { name: /^Lena/ }).click();
    await dlg(page).last().getByText('Noch keine Bio.').waitFor();
    ok('Ohne Migration: keine Badges, Profil trotzdem da');
  }
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.message, '\n', e.stack?.split('\n').slice(1, 3).join('\n'));
}
if (!fehler) console.log('\nALLE PROFIL-ANSICHT-TESTS BESTANDEN');
await beenden(fehler);
