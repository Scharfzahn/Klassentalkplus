// Ende-zu-Ende-Test: Shop-Bundles (Migration 0042). Admins fassen Artikel zu einem günstigeren Paket zusammen; Mitglieder kaufen es
// (bei Teilbesitz anteilig günstiger), die Artikel landen einzeln in „Meine Artikel“. Admins ändern, blenden aus und löschen Bundles.
// Start: node tests/e2e/shop-buendel.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const X1 = 'f0000000-0000-4000-8000-000000000001', X2 = 'f0000000-0000-4000-8000-000000000002', X3 = 'f0000000-0000-4000-8000-000000000003', BU = 'f0000000-0000-4000-8000-0000000000b1';
const jetzt = () => new Date().toISOString();
const shopDaten = (b, mitBundle = true) => {
  b.shop.push(
    { id: X1, name: 'Meer', preis: 30, pfad: `shop/${X1}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, created_at: jetzt() },
    { id: X2, name: 'Wald', preis: 20, pfad: `shop/${X2}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, created_at: jetzt() },
    { id: X3, name: 'Goldring', preis: 50, pfad: 'deko:gold', art: 'deko', kategorie: 'Avatar-Deko', aktiv: true, created_at: jetzt() },
  );
  if (mitBundle) {
    b.buendel.push({ id: BU, name: 'Starterpaket', beschreibung: 'Alles für den Anfang.', kategorie: 'Filme', preis: 70, aktiv: true, sichtbar_bis: null, position: 0, created_at: jetzt() });
    b.buendelArtikel.push({ buendel_id: BU, artikel_id: X1 }, { buendel_id: BU, artikel_id: X2 }, { buendel_id: BU, artikel_id: X3 });
  }
};
let fehler = 0;
try {
  // 1) Mitglied: Bundle sehen, kaufen, alle Artikel gehören ihm
  {
    const b = daten();
    shopDaten(b);
    b.auraKorrektur[NOAH.id] = 100;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, dunkel: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('listitem', { name: /^Bundle Starterpaket, 3 Artikel, 70 Aura/ }).waitFor();
    assert.equal(await shop.getByRole('tab', { name: 'Bundles' }).count(), 0, 'kein eigener Bundles-Reiter: Bundles liegen in ihrer Kategorie');
    await foto(page, 'buendel-start');
    await shop.getByRole('tab', { name: 'Filme' }).click();
    const reihe = shop.getByRole('listitem');
    assert.match(await reihe.first().getAttribute('aria-label'), /^Bundle Starterpaket/, 'Bundle steht in der Reihe vor den Artikeln');
    assert.match(await reihe.nth(1).getAttribute('aria-label'), /^Meer/, 'danach die Artikel der Kategorie');
    await shop.locator('.shop2-karte--buendel .buendel-vorschau__schild').waitFor();
    await shop.locator('.shop2-karte--buendel .buendel-vorschau__deko .deko--gold').waitFor({ state: 'attached' });
    await foto(page, 'buendel-kategorie');
    ok('Bundle liegt in seiner Kategorie, vor den Artikeln, mit Schild- und Deko-Vorschau');
    await shop.getByRole('listitem', { name: /^Bundle Starterpaket/ }).click();
    const blatt = page.locator('.blatt').last();
    await blatt.getByRole('heading', { name: 'Starterpaket' }).waitFor();
    assert.equal(await blatt.getByRole('list', { name: 'Enthaltene Artikel' }).getByRole('listitem').count(), 3);
    await blatt.getByText('Du sparst 30').waitFor();
    await foto(page, 'buendel-details');
    ok('Bundle: Liste der Artikel, 100 einzeln → 70, „Du sparst 30“');
    await blatt.getByRole('button', { name: 'Für 70 Aura kaufen' }).click();
    await page.getByRole('button', { name: 'Kaufen', exact: true }).click();
    await page.getByText(/Gekauft! Du findest alles/).waitFor();
    assert.equal(b.auraKorrektur[NOAH.id], 30, '100 − 70 = 30 Aura');
    assert.equal(b.kaeufe.filter((k) => k.user_id === NOAH.id).length, 3, 'drei einzelne Käufe');
    assert.equal(b.kaeufe.reduce((n, k) => n + k.preis, 0), 70, 'verteilter Preis = gezahlt');
    await shop.getByRole('listitem', { name: /^Bundle Starterpaket, 3 Artikel, alles gekauft/ }).waitFor();
    await shop.getByRole('tab', { name: 'Meine Artikel' }).click();
    assert.equal(await shop.getByRole('listitem', { name: /^Bundle/ }).count(), 0, 'in „Meine Artikel“ stehen nur Artikel');
    await shop.getByRole('listitem', { name: /^Meer, gekauft/ }).waitFor();
    await shop.getByRole('listitem', { name: /^Goldring, gekauft/ }).waitFor();
    ok('Bundle kaufen: Aura −70, alle drei Artikel in „Meine Artikel“, Bundle zeigt „alles gekauft“');
    await page.keyboard.press('Escape');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // 2) Teilbesitz: anteilig günstiger; zu wenig Aura
  {
    const b = daten();
    shopDaten(b);
    b.kaeufe.push({ user_id: NOAH.id, artikel_id: X3, preis: 50 });
    b.auraKorrektur[NOAH.id] = 30;
    const { ctx, page } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    // fehlend 30 + 20 = 50 von 100 → 35 Aura
    await shop.getByRole('listitem', { name: /^Bundle Starterpaket, 3 Artikel, 35 Aura/ }).click();
    const blatt = page.locator('.blatt').last();
    await blatt.getByRole('button', { name: 'Für 35 Aura kaufen' }).click();
    await page.getByText('Dafür brauchst du 35 Aura (du hast 30).').waitFor();
    assert.equal(b.kaeufe.length, 1, 'nichts gekauft');
    ok('Teilbesitz: nur 35 statt 70 Aura; zu wenig Aura → Hinweis, nichts passiert');
    await ctx.close();
  }
  // 3) Admin: Bundle anlegen, ändern, ausblenden, löschen; Mitglieder sehen Ausgeblendetes nicht
  {
    const b = daten(EMANUEL);
    shopDaten(b, false);
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await page.getByRole('button', { name: 'Neues Bundle' }).click();
    const blatt = page.locator('.blatt').last();
    await blatt.getByLabel('Name', { exact: true }).fill('Duo');
    await blatt.getByLabel('Bundle-Preis in Aura').fill('40');
    await blatt.getByLabel('Kategorie').fill('Länder');
    await blatt.getByRole('button', { name: 'Bundle anlegen' }).click();
    await page.getByText('Ein Bundle braucht mindestens zwei Artikel.').waitFor();
    await blatt.getByLabel(/^Meer/).check();
    await blatt.getByLabel(/^Wald/).check();
    await blatt.getByText(/2 Artikel, einzeln zusammen 50 Aura\. Ersparnis: 10 Aura/).waitFor();
    await foto(page, 'buendel-admin');
    await blatt.getByRole('button', { name: 'Bundle anlegen' }).click();
    await page.getByText('Bundle ist im Shop!').waitFor();
    assert.equal(b.buendel.length, 1);
    assert.equal(b.buendel[0].kategorie, 'Länder');
    assert.deepEqual(b.buendelArtikel.map((z) => z.artikel_id).sort(), [X1, X2].sort());
    await shop.getByRole('tab', { name: 'Länder' }).waitFor();
    await shop.getByRole('tab', { name: 'Länder' }).click();
    await shop.getByRole('listitem', { name: /^Bundle Duo, 2 Artikel, 40 Aura/ }).waitFor();
    ok('Admin: Bundle anlegen mit Kategorie (neue Kategorie entsteht), Ersparnis wird angezeigt');

    await shop.getByRole('listitem', { name: /^Bundle Duo/ }).click();
    await page.getByRole('button', { name: 'Bundle bearbeiten' }).click();
    const e = page.locator('.blatt').last();
    await e.getByLabel(/^Goldring/).check();
    await e.getByLabel(/^Wald/).uncheck();
    await e.getByLabel('Bundle-Preis in Aura').fill('60');
    await e.getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Gespeichert.').waitFor();
    assert.equal(b.buendel[0].preis, 60);
    assert.deepEqual(b.buendelArtikel.map((z) => z.artikel_id).sort(), [X1, X3].sort());
    ok('Admin: Artikel tauschen und Preis ändern');

    await shop.getByRole('listitem', { name: /^Bundle Duo/ }).click();
    await page.locator('.blatt').last().getByRole('button', { name: 'Ausblenden' }).click();
    await page.getByText('Ausgeblendet.').waitFor();
    assert.equal(b.buendel[0].aktiv, false);
    await shop.getByRole('listitem', { name: /^Bundle Duo.*ausgeblendet/ }).waitFor();
    ok('Admin: Bundle ausblenden (Admins sehen es weiter, markiert)');

    // „Als Mitglied ansehen“: ausgeblendetes Bundle und alle Admin-Knöpfe sind weg, die Kategorie ohne sichtbare Karten auch
    await page.getByRole('button', { name: 'Als Mitglied ansehen' }).click();
    await page.getByText(/Ansicht als Mitglied/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Als Mitglied ansehen' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('button', { name: 'Hinzufügen' }).count(), 0, '„+“ ist weg');
    assert.equal(await shop.getByRole('tab', { name: 'Länder' }).count(), 0, 'Kategorie, die nur ein ausgeblendetes Bundle enthält, ist weg');
    await shop.getByRole('listitem', { name: /^Meer/ }).first().click();
    const mb = page.locator('.blatt').last();
    await mb.getByRole('button', { name: /kaufen/ }).waitFor();
    assert.equal(await mb.getByRole('button', { name: /Bearbeiten/ }).count(), 0, 'keine Admin-Knöpfe in den Details');
    assert.equal(await mb.getByRole('button', { name: 'Aus dem Shop nehmen' }).count(), 0);
    await foto(page, 'buendel-mitglied');
    await page.keyboard.press('Escape');
    await page.locator('.schleier').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Als Mitglied ansehen' }).click();
    await shop.getByRole('tab', { name: 'Länder' }).waitFor();
    await page.getByRole('button', { name: 'Hinzufügen' }).waitFor();
    ok('Admin: „Als Mitglied ansehen“ blendet Admin-Knöpfe und Ausgeblendetes aus, zurück mit demselben Knopf');

    await shop.getByRole('listitem', { name: /^Bundle Duo/ }).click();
    await page.locator('.blatt').last().getByRole('button', { name: 'Bundle löschen' }).click();
    await page.getByRole('button', { name: 'Löschen', exact: true }).click();
    await page.getByText('Bundle gelöscht.').waitFor();
    assert.equal(b.buendel.length, 0);
    assert.equal(b.shop.length, 3, 'Artikel bleiben');
    ok('Admin: Bundle löschen, Artikel bleiben im Shop');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  // 4) Mitglied sieht ausgeblendete Bundles nicht
  {
    const b = daten();
    shopDaten(b);
    b.buendel[0].aktiv = false;
    const { ctx, page } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('listitem', { name: /^Meer/ }).waitFor();
    assert.equal(await shop.getByRole('listitem', { name: /^Bundle/ }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Als Mitglied ansehen' }).count(), 0, 'Mitglieder haben den Umschalter nicht');
    ok('Mitglied: ausgeblendete Bundles sind weg');
    await ctx.close();
  }
  // 5) Admin: Bundles in einer Kategorie nach vorne/hinten schieben (bestimmt die Reihenfolge bei „Empfohlen“)
  {
    const b = daten(EMANUEL);
    shopDaten(b);
    const BU2 = 'f0000000-0000-4000-8000-0000000000b2';
    b.buendel.push({ id: BU2, name: 'Zweierpack', beschreibung: null, kategorie: 'Filme', preis: 40, aktiv: true, sichtbar_bis: null, position: 1, created_at: jetzt() });
    b.buendelArtikel.push({ buendel_id: BU2, artikel_id: X1 }, { buendel_id: BU2, artikel_id: X2 });
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Filme' }).click();
    const namen = async () => (await shop.getByRole('listitem').evaluateAll((l) => l.map((x) => x.getAttribute('aria-label')))).filter((t) => t.startsWith('Bundle')).map((t) => t.split(',')[0]);
    assert.deepEqual(await namen(), ['Bundle Starterpaket', 'Bundle Zweierpack'], 'Start: Starterpaket vor Zweierpack');
    await shop.getByRole('listitem', { name: /^Bundle Zweierpack/ }).click();
    const blatt = page.locator('.blatt').last();
    await blatt.getByRole('group', { name: 'Reihenfolge in der Kategorie' }).waitFor();
    await foto(page, 'buendel-reihenfolge');
    await blatt.getByRole('button', { name: 'Nach vorne' }).click();
    await expectNamen(['Bundle Zweierpack', 'Bundle Starterpaket']);
    assert.equal(b.buendel.find((x) => x.id === BU2).position, 0, 'Zweierpack hat Position 0');
    assert.equal(b.buendel.find((x) => x.id === BU).position, 1, 'Starterpaket rückt auf 1');
    ok('Admin: „Nach vorne“ tauscht die Bundles und speichert die Positionen');
    await blatt.getByRole('button', { name: 'Nach hinten' }).click();
    await expectNamen(['Bundle Starterpaket', 'Bundle Zweierpack']);
    assert.equal(b.buendel.find((x) => x.id === BU).position, 0);
    assert.equal(b.buendel.find((x) => x.id === BU2).position, 1);
    // am Rand passiert nichts (und es kommt kein Fehler)
    await blatt.getByRole('button', { name: 'Nach hinten' }).click();
    await expectNamen(['Bundle Starterpaket', 'Bundle Zweierpack']);
    ok('Admin: „Nach hinten“ stellt die alte Reihenfolge wieder her; am Ende passiert nichts');
    // Mitglieder sehen die Knöpfe nicht
    await page.keyboard.press('Escape');
    await page.locator('.schleier').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Als Mitglied ansehen' }).click();
    await shop.getByRole('listitem', { name: /^Bundle Zweierpack/ }).click();
    const mb = page.locator('.blatt').last();
    await mb.getByRole('button', { name: /kaufen/ }).waitFor();
    assert.equal(await mb.getByRole('button', { name: 'Nach vorne' }).count(), 0, 'Mitglieder-Ansicht: keine Verschiebe-Knöpfe');
    ok('Mitglieder-Ansicht: keine Verschiebe-Knöpfe');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();

    async function expectNamen(soll) {
      await page.waitForFunction((s) => {
        const l = [...document.querySelectorAll('[role="dialog"] [role="listitem"]')].map((x) => x.getAttribute('aria-label')).filter((t) => t?.startsWith('Bundle')).map((t) => t.split(',')[0]);
        return JSON.stringify(l) === JSON.stringify(s);
      }, soll, { timeout: 4000 }).catch(async () => { assert.deepEqual(await namen(), soll); });
    }
  }
  console.log('\nALLE SHOP-BUNDLE-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 9).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
