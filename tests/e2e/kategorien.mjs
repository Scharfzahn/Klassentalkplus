// Ende-zu-Ende-Test der Kategorien (Migration 0023): anlegen, Kanal zuordnen, Kanalliste mit Überschrift,
// auf- und zuklappen, umbenennen, sortieren, löschen (Kanäle bleiben). Mitglieder sehen nur, verwalten nicht.
// Start: node tests/e2e/kategorien.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, beenden, csp, daten, foto, ok, oeffnen } from './umgebung.mjs';

let fehler = 0;
const verw = (page) => page.locator('.blatt--hoch');
const letzterDialog = (page) => page.locator('.schleier[role="dialog"]').last();
const listeTexte = (page) => page.locator('.kanalliste').evaluate((n) => [...n.querySelectorAll('.kanalliste__titel, .kanal__name')].map((x) => x.textContent.trim()));

try {
  // 1) Admin legt Kategorien an und ordnet zu
  {
    const b = daten(EMANUEL);
    const { ctx, page, probleme } = await oeffnen(b);
    const liste = page.getByRole('navigation', { name: 'Kanäle' });
    await liste.getByText('allgemein').waitFor();
    await page.getByRole('button', { name: 'Verwaltung' }).click();
    const v = verw(page);
    await v.getByRole('tab', { name: 'Kanäle' }).click();
    await v.getByRole('heading', { name: 'Kategorien (0)' }).waitFor();

    for (const name of ['Lernen', 'Freizeit']) {
      await v.getByRole('button', { name: /Neue Kategorie/ }).click();
      await v.getByLabel('Name', { exact: true }).fill(`  ${name} `);
      await v.getByRole('button', { name: 'Kategorie anlegen' }).click();
      await v.getByRole('button', { name: `Kategorie ${name} bearbeiten` }).waitFor();
    }
    assert.deepEqual(b.kategorien.map((k) => [k.name, k.position]), [['Lernen', 1], ['Freizeit', 2]]);
    await v.getByRole('button', { name: /Neue Kategorie/ }).click();
    await v.getByLabel('Name', { exact: true }).fill('lernen');
    await v.getByRole('button', { name: 'Kategorie anlegen' }).click();
    await v.getByRole('alert').filter({ hasText: 'gibt es schon' }).waitFor();
    await v.getByRole('button', { name: /Kanäle/ }).click();
    ok('Kategorien anlegen (Name getrimmt, ans Ende), doppelter Name abgewiesen');

    // leere Kategorie: nur Admins sehen die Überschrift
    await liste.getByRole('button', { name: /Kategorie Lernen, 0 Kanäle/ }).waitFor();

    await v.getByRole('button', { name: 'Kanal hausaufgaben bearbeiten' }).click();
    await v.getByLabel('Kategorie', { exact: true }).selectOption({ label: 'Lernen' });
    await v.getByRole('button', { name: 'Speichern' }).click();
    await v.getByRole('button', { name: 'Kanal hausaufgaben bearbeiten' }).waitFor();
    const lernen = b.kategorien.find((k) => k.name === 'Lernen');
    assert.equal(b.kanaele.find((k) => k.name === 'hausaufgaben').kategorie_id, lernen.id);
    await page.waitForFunction(() => [...document.querySelectorAll('.kanalliste .kanalliste__titel')].some((t) => t.textContent.includes('Lernen')));
    assert.deepEqual(await listeTexte(page), ['Kanäle', 'ankündigungen', 'allgemein', 'Lernen', 'hausaufgaben', 'Freizeit']);
    ok('Kanal einer Kategorie zuordnen: steht in der Liste unter der Überschrift');

    // sortieren
    await v.getByRole('button', { name: 'Kategorie Freizeit nach oben' }).click();
    await page.waitForFunction(() => document.querySelector('.kanalliste .kanalliste__kategorie')?.textContent.includes('Freizeit'));
    assert.deepEqual([...b.kategorien].sort((x, y) => x.position - y.position).map((k) => k.name), ['Freizeit', 'Lernen']);
    ok('Kategorien sortieren');

    // umbenennen
    await v.getByRole('button', { name: 'Kategorie Lernen bearbeiten' }).click();
    await v.getByLabel('Name', { exact: true }).fill('Schule');
    await v.getByRole('button', { name: 'Speichern' }).click();
    await liste.getByRole('button', { name: /Kategorie Schule, 1 Kanal/ }).waitFor();
    ok('Kategorie umbenennen');
    await page.getByRole('button', { name: 'Fertig' }).click();
    await foto(page, 'kategorien-liste');

    // auf- und zuklappen (merkt sich der Browser)
    const kopf = liste.getByRole('button', { name: /Kategorie Schule/ });
    await kopf.click();
    await liste.getByRole('button', { name: /Kategorie Schule, 1 Kanal, aufklappen/ }).waitFor();
    assert.equal(await liste.locator('.kanal__name', { hasText: 'hausaufgaben' }).count(), 0, 'zugeklappt: Kanal versteckt');
    assert.equal(await liste.getByRole('button', { name: /Kategorie Schule/ }).getAttribute('aria-expanded'), 'false');
    await page.reload();
    await liste.getByRole('button', { name: /Kategorie Schule, 1 Kanal, aufklappen/ }).waitFor();
    await liste.getByRole('button', { name: /Kategorie Schule/ }).click();
    await liste.locator('.kanal__name', { hasText: 'hausaufgaben' }).waitFor();
    ok('Kategorie auf- und zuklappen, bleibt nach dem Neuladen gemerkt');

    // löschen: Kanal bleibt
    await page.getByRole('button', { name: 'Verwaltung' }).click();
    await v.getByRole('tab', { name: 'Kanäle' }).click();
    await v.getByRole('button', { name: 'Kategorie Schule bearbeiten' }).click();
    await v.getByRole('button', { name: /Kategorie löschen/ }).click();
    await letzterDialog(page).getByText(/bleiben mit allen Nachrichten erhalten/).waitFor();
    await letzterDialog(page).getByRole('button', { name: 'Kategorie löschen' }).click();
    await v.getByRole('button', { name: 'Kategorie Schule bearbeiten' }).waitFor({ state: 'detached' });
    assert.equal(b.kategorien.some((k) => k.name === 'Schule'), false);
    const ha = b.kanaele.find((k) => k.name === 'hausaufgaben');
    assert.ok(ha && ha.kategorie_id === null, 'Kanal bleibt, ohne Kategorie');
    await page.waitForFunction(() => ![...document.querySelectorAll('.kanalliste .kanalliste__titel')].some((t) => t.textContent.includes('Schule')));
    await liste.locator('.kanal__name', { hasText: 'hausaufgaben' }).waitFor();
    ok('Kategorie löschen: Rückfrage, Kanäle bleiben erhalten');
    assert.deepEqual(csp(probleme), []);
    await ctx.close();
  }

  // 2) Mitglied: sieht Kategorien mit Kanälen, keine leeren, keine Verwaltung
  {
    const b = daten(NOAH);
    b.kategorien.push({ id: 'kat-1', name: 'Lernen', position: 1 }, { id: 'kat-2', name: 'Leer', position: 2 });
    b.kanaele.find((k) => k.name === 'hausaufgaben').kategorie_id = 'kat-1';
    const { ctx, page } = await oeffnen(b, { dunkel: true });
    const liste = page.getByRole('navigation', { name: 'Kanäle' });
    await liste.getByRole('button', { name: /Kategorie Lernen, 1 Kanal/ }).waitFor();
    assert.equal(await liste.getByRole('button', { name: /Kategorie Leer/ }).count(), 0, 'leere Kategorie nicht sichtbar');
    assert.deepEqual(await listeTexte(page), ['Kanäle', 'ankündigungen', 'allgemein', 'Lernen', 'hausaufgaben']);
    await foto(page, 'kategorien-mitglied-dunkel');
    ok('Mitglied: sieht Kategorien mit Kanälen, leere nicht');
    await ctx.close();
  }

  // 3) Datenbank ohne Migration 0023: alles wie vorher
  {
    const b = daten(EMANUEL);
    b.ohneKategorien = true;
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('navigation', { name: 'Kanäle' }).getByText('allgemein').waitFor();
    await page.getByRole('button', { name: 'Verwaltung' }).click();
    await verw(page).getByRole('tab', { name: 'Kanäle' }).click();
    await verw(page).getByRole('button', { name: 'Kanal allgemein bearbeiten' }).waitFor();
    assert.equal(await verw(page).getByRole('button', { name: /Neue Kategorie/ }).count(), 0);
    ok('Ohne Migration 0023: keine Kategorien, Rest geht');
    await ctx.close();
  }
  console.log('\nALLE KATEGORIEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
