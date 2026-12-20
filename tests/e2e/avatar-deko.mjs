// Ende-zu-Ende-Test: Avatar-Deko (Migration 0039). Rahmen/Effekt um das Profilbild: im Shop kaufen (Aura wird abgezogen),
// tragen, in „Mein Konto“ wechseln/ablegen, bei anderen Personen sehen (Mitgliederliste, Chat); Admins stellen eigene Dekos ein.
// Start: node tests/e2e/avatar-deko.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

const GOLD = 'd0000000-0000-4000-8000-000000000001', NEON = 'd0000000-0000-4000-8000-000000000002', SCHILD = 'd0000000-0000-4000-8000-000000000003';
const jetzt = () => new Date().toISOString();
const shopDaten = (b) => b.shop.push(
  { id: GOLD, name: 'Goldring', beschreibung: 'Ein schimmernder Ring aus Gold.', preis: 15, pfad: 'deko:gold', art: 'deko', kategorie: 'Avatar-Deko', aktiv: true, created_at: jetzt() },
  { id: NEON, name: 'Neon', beschreibung: null, preis: 25, pfad: 'deko:neon', art: 'deko', kategorie: 'Avatar-Deko', aktiv: true, created_at: jetzt() },
  { id: SCHILD, name: 'Meer', beschreibung: null, preis: 5, pfad: `shop/${SCHILD}.png`, art: 'schild', kategorie: 'Filme', aktiv: true, created_at: jetzt() },
);
let fehler = 0;
try {
  // 1) Mitglied: sieht fremde Deko, kauft und trägt eine, wechselt/legt in „Mein Konto“ ab
  {
    const b = daten();
    shopDaten(b);
    b.auraKorrektur[NOAH.id] = 30;
    b.kaeufe.push({ user_id: EMANUEL.id, artikel_id: NEON, preis: 25 });
    b.leute.find((p) => p.id === EMANUEL.id).avatar_deko_artikel = NEON;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, dunkel: true });
    await page.locator(`.mitglieder-spalte [data-avatar-id="${EMANUEL.id}"] .deko--neon`).waitFor({ state: 'attached' });
    await page.getByRole('link', { name: /allgemein/ }).click();
    await verlauf(page).locator(`.avatar[data-avatar-id="${EMANUEL.id}"] .deko--neon`).first().waitFor({ state: 'attached' });
    ok('Deko einer anderen Person: in der Mitgliederliste und im Chat um ihr Profilbild');

    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Avatar-Deko' }).click();
    await shop.getByRole('listitem', { name: /^Goldring, 15 Aura/ }).waitFor();
    assert.equal(await shop.getByRole('listitem', { name: /^Meer/ }).count(), 0, 'Schilder stehen in ihrer eigenen Kategorie');
    await shop.locator('.shop2-karte .deko--gold').waitFor({ state: 'attached' });
    await page.waitForTimeout(400);
    await foto(page, 'deko-shop');
    await shop.getByRole('listitem', { name: /^Goldring/ }).click();
    await page.locator('.blatt .deko-vorschau .deko--gold').waitFor({ state: 'attached' });
    await page.getByRole('button', { name: 'Für 15 Aura kaufen' }).click();
    await page.getByRole('button', { name: 'Kaufen', exact: true }).click();
    await page.getByText('Gekauft und angelegt!').waitFor();
    assert.equal(b.auraKorrektur[NOAH.id], 15, 'Aura −15');
    assert.deepEqual(b.aufrufe.profil.at(-1).daten, { avatar_deko_artikel: GOLD });
    assert.equal(b.aufrufe.profil.some((p) => 'namensschild_artikel' in p.daten), false, 'eine Deko berührt das Namensschild nicht');
    await shop.getByRole('listitem', { name: /^Goldring, trägst du/ }).waitFor();
    ok('Deko kaufen: Aura abgezogen, sofort getragen, Karte zeigt „trägst du“');
    await page.keyboard.press('Escape');
    await shop.waitFor({ state: 'detached' });
    await page.locator(`.nutzer .avatar[data-avatar-id="${NOAH.id}"] .deko--gold`).waitFor({ state: 'attached' });
    await foto(page, 'deko-chat');
    ok('Eigene Deko sofort in der Leiste unten');

    await page.getByRole('button', { name: 'Mein Konto' }).click();
    const wahl = page.getByRole('radiogroup', { name: 'Avatar-Deko' });
    await wahl.getByRole('radio', { name: 'Goldring' }).waitFor();
    assert.equal(await wahl.getByRole('radio', { name: 'Neon' }).count(), 0, 'nur gekaufte Dekos');
    await wahl.getByRole('radio', { name: 'Goldring' }).scrollIntoViewIfNeeded();
    await foto(page, 'deko-konto');
    await wahl.getByRole('radio', { name: 'Keine Deko' }).click();
    await page.locator('.nutzer .deko').waitFor({ state: 'detached' });
    assert.deepEqual(b.aufrufe.profil.at(-1).daten, { avatar_deko_artikel: null });
    await wahl.getByRole('radio', { name: 'Goldring' }).click();
    await page.locator(`.nutzer .avatar[data-avatar-id="${NOAH.id}"] .deko--gold`).waitFor({ state: 'attached' });
    ok('Mein Konto: Deko ablegen und wieder anlegen');
    await page.keyboard.press('Escape');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }

  // 2) Zu wenig Aura: Hinweis. Admin stellt eine eigene Deko ein (Bild mit Transparenz), JPEG wird abgelehnt
  {
    const b = daten(EMANUEL);
    shopDaten(b);
    b.auraKorrektur[EMANUEL.id] = 0;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await shop.getByRole('tab', { name: 'Avatar-Deko' }).click();
    await shop.getByRole('listitem', { name: /^Neon/ }).click();
    await page.getByRole('button', { name: 'Für 25 Aura kaufen' }).click();
    await page.getByText('Dafür brauchst du 25 Aura (du hast 0).').waitFor();
    ok('Zu wenig Aura: Hinweis, nichts passiert (auch für Admins)');
    await page.keyboard.press('Escape');
    await page.locator('.schleier').waitFor({ state: 'detached' });

    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await page.getByRole('button', { name: 'Neuer Artikel' }).click();
    const blatt = page.locator('.blatt').last();
    await blatt.getByLabel('Art').selectOption('deko');
    await blatt.getByText(/transparenter Mitte/).waitFor();
    assert.equal(await blatt.getByLabel('Kategorie').inputValue(), 'Avatar-Deko', 'Kategorie wird vorgeschlagen');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    await blatt.getByLabel(/^Datei/).setInputFiles({ name: 'rahmen.jpg', mimeType: 'image/jpeg', buffer: png });
    await blatt.getByLabel('Name', { exact: true }).fill('Eigener Rahmen');
    await blatt.getByLabel('Preis in Aura').fill('40');
    await blatt.getByRole('button', { name: 'In den Shop stellen' }).click();
    await page.getByText('Eine Deko braucht eine transparente Mitte').waitFor();
    assert.equal(b.aufrufe.shopNeu, undefined, 'JPEG wird nicht hochgeladen');
    await blatt.getByLabel(/^Datei/).setInputFiles({ name: 'rahmen.png', mimeType: 'image/png', buffer: png });
    await blatt.getByRole('button', { name: 'In den Shop stellen' }).click();
    await page.getByText('Im Shop!').waitFor();
    const neu = b.shop.find((x) => x.name === 'Eigener Rahmen');
    assert.equal(neu.art, 'deko');
    assert.match(neu.pfad, /^shop\/[0-9a-f-]{36}\.png$/);
    assert.equal(neu.preis, 40);
    await shop.getByRole('listitem', { name: /^Eigener Rahmen, 40 Aura/ }).waitFor();
    await shop.locator('.shop2-karte img.nschild__bild').first().waitFor({ state: 'attached' });
    ok('Admin: eigene Deko einstellen (PNG), JPEG wird abgelehnt, erscheint in der Kategorie');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }
  console.log('\nALLE AVATAR-DEKO-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 9).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
