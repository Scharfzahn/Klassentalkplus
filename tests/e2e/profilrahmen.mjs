// Ende-zu-Ende-Test: Profilrahmen und Profildeko (Migration 0048). Rahmen liegt um die ganze Profilkarte; die Profildeko läuft beim
// Öffnen genau einmal, verschwindet und läuft beim nächsten Öffnen wieder. Kaufen, tragen, ablegen; Admins laden eine ZIP hoch.
// Start: node tests/e2e/profilrahmen.mjs   (Bildschirmfotos nach $KF_SHOTS; echte Pakete zum Ansehen: KF_RAHMEN_ZIP, KF_EFFEKT_ZIP)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { EMANUEL, NOAH, csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

const ID = (n) => `e0000000-0000-4000-8000-00000000000${n}`;
const eingebaut = [['katze', 'rahmen', 'Katze', 35], ['sterne', 'rahmen', 'Sternennacht', 30], ['ranken', 'rahmen', 'Blätterranke', 25],
  ['schnee', 'effekt', 'Schneefall', 20], ['konfetti', 'effekt', 'Konfetti', 20], ['funken', 'effekt', 'Funkenflug', 25]];
const shopDaten = (b) => eingebaut.forEach(([k, art, name, preis], i) => b.shop.push({ id: ID(i), name, beschreibung: null, preis, pfad: `${art}:${k}`, art, teile: null,
  kategorie: art === 'rahmen' ? 'Profilrahmen' : 'Profildeko', position: i, aktiv: true, created_at: new Date().toISOString() }));

/** Kleine ZIP ohne Kompression. */
function zip(dateien) {
  const teile = [], verz = [];
  let pos = 0;
  for (const [name, inhalt] of Object.entries(dateien)) {
    const n = Buffer.from(name), d = Buffer.from(inhalt), k = Buffer.alloc(30), v = Buffer.alloc(46);
    k.writeUInt32LE(0x04034b50); k.writeUInt32LE(crc32(d), 14); k.writeUInt32LE(d.length, 18); k.writeUInt32LE(d.length, 22); k.writeUInt16LE(n.length, 26);
    v.writeUInt32LE(0x02014b50); v.writeUInt32LE(crc32(d), 16); v.writeUInt32LE(d.length, 20); v.writeUInt32LE(d.length, 24); v.writeUInt16LE(n.length, 28); v.writeUInt32LE(pos, 42);
    teile.push(k, n, d); verz.push(v, n); pos += 30 + n.length + d.length;
  }
  const mitte = Buffer.concat(verz), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50); e.writeUInt16LE(Object.keys(dateien).length, 8); e.writeUInt16LE(Object.keys(dateien).length, 10); e.writeUInt32LE(mitte.length, 12); e.writeUInt32LE(pos, 16);
  return Buffer.concat([...teile, mitte, e]);
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const ebene = (filename, order, anchor) => ({ filename, style: { role: 'frame_layer', layer_index: 0, order, anchor, inner_width: 1200, overflow_top: 300, overflow_bottom: 200, overflow_horizontal: 56 } });
const RAHMEN_ZIP = zip({ 'R/a.png': PNG, 'R/b.png': PNG, 'R/layout.json': JSON.stringify({ itemName: 'Testrahmen', parts: [ebene('a.png', 'front', 'top'), ebene('b.png', 'back', 'center')] }) });
const lauf = (filename, loop, start) => ({ filename, style: { role: 'effect', loop, start, duration: 1200, width: 450, height: 880, left: 0, top: 0 } });
const EFFEKT_ZIP = zip({ 'E/1.png': Buffer.concat([PNG, Buffer.alloc(6.5 * 1024 * 1024)]), // wie ein großes APNG (über der alten 3-MB-Grenze)
  'E/2.png': PNG, 'E/3.png': PNG, 'E/layout.json': JSON.stringify({ itemName: 'Testdeko', parts: [lauf('1.png', false, 0), lauf('2.png', true, 5000), { filename: '3.png', style: { role: 'thumbnail' } }] }) });

/** Profil von Emanuel öffnen, so wie man es in der App tut: Mitgliederliste, dann die Person. */
async function profilAuf(page) {
  if (!page.url().includes('#/k/')) await page.getByRole('link', { name: /allgemein/ }).click();
  await page.getByRole('button', { name: /^Mitglieder/ }).first().click();
  await page.locator('.blatt .mitglied__knopf').filter({ hasText: 'Emanuel' }).click();
}
let fehler = 0;
try {
  // 1) Fremdes Profil: Rahmen um die Karte, Profildeko läuft je Öffnen einmal
  for (const breit of [true, false]) {
    const b = daten();
    shopDaten(b);
    Object.assign(b.leute.find((p) => p.id === EMANUEL.id), { profil_rahmen_artikel: ID(0), profil_effekt_artikel: ID(3), bio: 'Hallo!' });
    const { ctx, page, probleme } = await oeffnen(b, { breit, dunkel: breit });
    page.setDefaultTimeout(8000);
    await profilAuf(page);
    const huelle = page.locator('.profil-huelle');
    await huelle.locator('> .peffekt--schnee').waitFor({ state: 'attached' });
    assert.equal(await huelle.locator('> .prahmen').count(), 4);
    await page.waitForTimeout(1500);
    await foto(page, `rahmen-katze-${breit ? 'breit' : 'mobil'}`);
    const m = await huelle.evaluate((h) => {
      const r = (n) => n.getBoundingClientRect(), k = r(h.querySelector('.blatt')), o = r(h.querySelector('.prahmen--oben')), u = r(h.querySelector('.prahmen--unten'));
      return { oben: k.top - o.top, links: k.left - o.left, unten: u.bottom - k.bottom, b: k.width, oTop: o.top, uBot: u.bottom, l: o.left, re: o.right, vw: innerWidth, vh: innerHeight };
    });
    assert.ok(Math.abs(m.oben - m.b * 260 / 1200) < 2 && Math.abs(m.unten - m.b * 120 / 1200) < 2 && Math.abs(m.links - m.b * 56 / 1200) < 2, `Rahmen sitzt: ${JSON.stringify(m)}`);
    assert.ok(m.oTop >= -1 && m.uBot <= m.vh + 1 && m.l >= -1 && m.re <= m.vw + 1, `Rahmen ganz im Bild: ${JSON.stringify(m)}`);
    await huelle.locator('> .peffekt').waitFor({ state: 'detached', timeout: 7000 });
    b.push('profiles', 'UPDATE', b.leute.find((p) => p.id === EMANUEL.id)); // neue Daten bei offenem Profil starten sie nicht neu
    await page.waitForTimeout(400);
    assert.equal(await huelle.locator('> .peffekt').count(), 0, 'läuft nur einmal');
    await page.keyboard.press('Escape');
    await huelle.waitFor({ state: 'detached' });
    if (breit) { await profilAuf(page); await huelle.locator('> .peffekt--schnee').waitFor({ state: 'attached' }); }
    ok(`${breit ? 'Breit' : 'Mobil'}: Rahmen sitzt um die Karte, Profildeko läuft einmal${breit ? ' und beim nächsten Öffnen wieder' : ''}`);
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    assert.deepEqual(probleme.filter((t) => t.startsWith('pageerror')), []);
    await ctx.close();
  }

  // 2) Kaufen, tragen, in „Mein Konto“ ablegen
  {
    const b = daten();
    shopDaten(b);
    b.auraKorrektur[NOAH.id] = 60;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, dunkel: true });
    page.setDefaultTimeout(8000);
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    await foto(page, 'rahmen-shop');
    for (const [kat, name, preis, feld, id] of [['Profilrahmen', 'Sternennacht', 30, 'profil_rahmen_artikel', ID(1)], ['Profildeko', 'Konfetti', 20, 'profil_effekt_artikel', ID(4)]]) {
      await shop.getByRole('tab', { name: kat }).click();
      await shop.getByRole('listitem', { name: new RegExp(`^${name}`) }).click();
      await page.waitForTimeout(900);
      await foto(page, `rahmen-details-${name}`);
      if (kat === 'Profildeko') {
        await page.locator('.mini-profil--gross > .peffekt').waitFor({ state: 'detached', timeout: 7000 });
        await page.getByRole('button', { name: 'Nochmal abspielen' }).click();
        await page.locator('.mini-profil--gross > .peffekt').waitFor({ state: 'attached' });
      }
      await page.getByRole('button', { name: `Für ${preis} Aura kaufen` }).click();
      await page.getByRole('button', { name: 'Kaufen', exact: true }).click();
      await shop.getByRole('listitem', { name: new RegExp(`^${name}, trägst du`) }).waitFor();
      assert.equal(b.leute.find((p) => p.id === NOAH.id)[feld], id);
      await page.locator('.schleier').first().waitFor({ state: 'detached' });
    }
    await page.keyboard.press('Escape');
    await shop.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    await page.locator('.profil-huelle:not(.mini-profil) > .peffekt--konfetti').waitFor({ state: 'attached' }); // eigene Profildeko läuft auch über die Leiste unten
    const wahl = page.getByRole('radiogroup', { name: 'Profilrahmen' });
    await wahl.getByRole('radio', { name: 'Sternennacht', checked: true }).waitFor();
    await wahl.scrollIntoViewIfNeeded();
    await foto(page, 'rahmen-konto');
    await wahl.getByRole('radio', { name: 'Kein Rahmen' }).click();
    await wahl.getByRole('radio', { name: 'Kein Rahmen', checked: true }).waitFor();
    assert.deepEqual(b.aufrufe.profil.at(-1).daten, { profil_rahmen_artikel: null });
    ok('Rahmen und Profildeko kaufen, tragen, ablegen');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await ctx.close();
  }

  // 3) Admin: ZIP hochladen (falsche Art, fehlende layout.json), Endlos-Teil fällt weg
  {
    const b = daten(EMANUEL);
    b.auraKorrektur[EMANUEL.id] = 50;
    const { ctx, page, probleme } = await oeffnen(b, { breit: true, dunkel: true });
    page.setDefaultTimeout(8000);
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    const shop = page.getByRole('dialog', { name: 'Shop' });
    const neu = async (art, buffer) => {
      await page.getByRole('button', { name: 'Hinzufügen' }).click();
      await page.getByRole('button', { name: 'Neuer Artikel' }).click();
      const blatt = page.locator('.blatt').last();
      await blatt.getByLabel('Art').selectOption(art);
      await blatt.getByLabel(/^Datei/).setInputFiles({ name: 'paket.zip', mimeType: 'application/zip', buffer });
      await blatt.getByLabel('Preis in Aura').fill('5');
      return { blatt, los: () => blatt.getByRole('button', { name: 'In den Shop stellen' }).click() };
    };
    const r = await neu('rahmen', zip({ 'x.png': PNG }));
    await r.los();
    await page.getByText('fehlt die layout.json').waitFor();
    await r.blatt.getByLabel(/^Datei/).setInputFiles({ name: 'p.zip', mimeType: 'application/zip', buffer: EFFEKT_ZIP });
    await r.los();
    await page.getByText('Das ist eine Profildeko, kein Rahmen').waitFor();
    assert.equal(b.aufrufe.shopNeu, undefined, 'nichts hochgeladen');
    await r.blatt.getByLabel(/^Datei/).setInputFiles({ name: 'p.zip', mimeType: 'application/zip', buffer: process.env.KF_RAHMEN_ZIP ? readFileSync(process.env.KF_RAHMEN_ZIP) : RAHMEN_ZIP });
    await r.los();
    await r.blatt.waitFor({ state: 'detached' });
    const e = await neu('effekt', process.env.KF_EFFEKT_ZIP ? readFileSync(process.env.KF_EFFEKT_ZIP) : EFFEKT_ZIP);
    await e.los();
    await e.blatt.waitFor({ state: 'detached' });
    const [rahmen, effekt] = b.shop;
    assert.equal(rahmen.kategorie, 'Profilrahmen');
    assert.equal(effekt.kategorie, 'Profildeko');
    if (!process.env.KF_RAHMEN_ZIP) assert.deepEqual(rahmen.teile.map(({ pfad, ...t }) => t), [{ ebene: 'vorn', anker: 'oben', innen: 1200, seite: 56, oben: 300, unten: 200 }, { ebene: 'hinten', anker: 'mitte', innen: 1200, seite: 56, oben: 300, unten: 200 }]);
    assert.deepEqual(effekt.teile.filter((t) => t.rolle === 'effekt').map((t) => t.start), [0], 'Endlos-Teil weggelassen');
    ok('Admin: ZIP einstellen, falsche Pakete werden erklärt und nicht hochgeladen');

    await shop.getByRole('tab', { name: 'Profildeko' }).click();
    await foto(page, 'paket-shop');
    await page.keyboard.press('Escape');
    b.kaeufe.push({ user_id: EMANUEL.id, artikel_id: rahmen.id, preis: 5 }, { user_id: EMANUEL.id, artikel_id: effekt.id, preis: 5 });
    const ich = b.leute.find((p) => p.id === EMANUEL.id);
    Object.assign(ich, { profil_rahmen_artikel: rahmen.id, profil_effekt_artikel: effekt.id });
    b.push('profiles', 'UPDATE', ich);
    await shop.waitFor({ state: 'detached' });
    await page.waitForTimeout(500);
    await profilAuf(page);
    const bild = page.locator('.profil-huelle > .peffekt img');
    await bild.waitFor({ state: 'attached' });
    const erste = await bild.getAttribute('src');
    assert.match(erste, /^blob:/);
    await page.waitForTimeout(process.env.KF_EFFEKT_ZIP ? 1300 : 50);
    await foto(page, 'paket-laeuft');
    await page.locator('.profil-huelle > .peffekt').waitFor({ state: 'detached', timeout: 7000 });
    await foto(page, 'paket-danach');
    await page.keyboard.press('Escape');
    await page.locator('.profil-huelle').waitFor({ state: 'detached' });
    await profilAuf(page);
    await bild.waitFor({ state: 'attached' });
    assert.notEqual(await bild.getAttribute('src'), erste, 'frische Adresse: Animation beginnt von vorn');
    ok('Hochgeladene Profildeko: läuft einmal, verschwindet, beim nächsten Öffnen von vorn');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    assert.deepEqual(probleme.filter((t) => t.startsWith('pageerror')), []);
    await ctx.close();
  }
  console.log('\nALLE PROFILRAHMEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 12).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
