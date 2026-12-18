// Ende-zu-Ende-Test: Lesebestätigungen. Normale Kanäle: ✓ / ✓✓, "Gelesen von", Teilen ein/aus.
// Ankündigungskanäle: "N von M gelesen", Namen nur für Autor und Moderation, "gelesen" = sichtbar.
// Das nachgebaute Supabase bildet die RLS-Regel nach: fremde Lesezeiger sieht man nur, wenn die Person teilt.
// Start: node tests/e2e/lesen.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, LENA, NOAH, csp, daten, foto, ok, oeffnen, beenden, verlauf } from './umgebung.mjs';

let fehler = 0;
const warteBis = async (fn, text, ms = 8000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};
const eigeneBlase = (page) => verlauf(page).locator('.blase', { hasText: 'Ich auch, bin um 15 Uhr da.' });
const haken = (page) => eigeneBlase(page).locator('.haken');
const label = async (page) => haken(page).getAttribute('aria-label');
const blatt = (page) => page.getByRole('dialog');
const min = (m) => new Date(Date.now() - m * 60_000).toISOString();
const ank = (b, von, body, minuten) => {
  const satz = { id: `a-${b.nachrichten.length}-${minuten}`, channel_id: 'c-ankündigungen', author_id: von.id, bot_slug: null, kind: 'text', body, reply_to: null, created_at: min(minuten), edited_at: null, deleted_at: null, deleted_by: null };
  b.nachrichten.push(satz);
  return satz;
};
const zaehler = (page, text) => verlauf(page).locator('.lese-stand', { hasText: text });

async function kanalOeffnen(page, name) {
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await verlauf(page).waitFor();
}

try {
  // 1) Normale Kanäle: ✓ gesendet, ✓✓ gelesen, farbig bei allen; "Gelesen von" live
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffnen(b);
    await kanalOeffnen(page, 'allgemein');
    await eigeneBlase(page).waitFor();
    assert.equal(await verlauf(page).locator('.haken').count(), 1, 'Haken nur an eigenen Nachrichten (hier genau eine)');
    assert.equal(await label(page), 'Gesendet');
    assert.equal(await haken(page).getAttribute('data-stufe'), '1', 'ein Haken');
    await foto(page, 'lesen-gesendet');

    b.markRead(LENA.id, 'c-allgemein');
    await warteBis(async () => (await label(page)) === 'Von 1 von 2 gelesen', 'Lena hat gelesen → ✓✓');
    assert.equal(await haken(page).getAttribute('data-stufe'), '2', 'zwei Haken');
    assert.equal(await haken(page).evaluate((n) => n.classList.contains('haken--alle')), false, 'noch nicht farbig');

    await haken(page).click();
    await blatt(page).getByRole('heading', { name: 'Gelesen von' }).waitFor();
    await blatt(page).getByRole('listitem', { name: /^Lena/ }).waitFor();
    assert.equal(await blatt(page).getByRole('listitem').count(), 2, 'Lena gelesen, Emanuel noch nicht');
    await blatt(page).getByText('Noch nicht gelesen · 1').waitFor();
    await foto(page, 'lesen-blatt-teilweise');

    b.markRead(EMANUEL.id, 'c-allgemein'); // offenes Blatt führt sich nach, Haken wird farbig
    await blatt(page).getByText('Gelesen · 2').waitFor();
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });
    assert.equal(await label(page), 'Von allen gelesen');
    assert.equal(await haken(page).evaluate((n) => n.classList.contains('haken--alle')), true, 'farbig: alle haben gelesen');
    await foto(page, 'lesen-alle');

    // Eine neue eigene Nachricht ist wieder nur "gesendet"
    await page.getByLabel('Nachricht schreiben').fill('Noch eine Frage');
    await page.getByRole('button', { name: 'Senden' }).click();
    const neu = verlauf(page).locator('.blase', { hasText: 'Noch eine Frage' });
    await neu.waitFor();
    assert.equal(await neu.locator('.haken').getAttribute('aria-label'), 'Gesendet');
    b.markRead(LENA.id, 'c-allgemein');
    await warteBis(async () => (await neu.locator('.haken').getAttribute('aria-label')) === 'Von 1 von 2 gelesen', 'neue Nachricht: ✓✓ nach Lenas Lesen');

    // Tastatur/Screenreader: die Details stehen auch im Aktionsblatt
    await eigeneBlase(page).click();
    await blatt(page).getByRole('button', { name: /Gelesen von/ }).click();
    await blatt(page).getByRole('heading', { name: 'Gelesen von' }).waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Normale Kanäle: ✓ → ✓✓ → farbig, "Gelesen von" live, auch über das Aktionsblatt');
    await ctx.close();
  }

  // 2) Teilen: andere hören auf zu teilen / ich höre auf zu teilen
  {
    const b = daten();
    b.markRead(LENA.id, 'c-allgemein');
    b.markRead(EMANUEL.id, 'c-allgemein');
    const { ctx, page } = await oeffnen(b, { breit: true }); // breit: Konto-Knopf und Chat gleichzeitig sichtbar
    await kanalOeffnen(page, 'allgemein');
    await warteBis(async () => (await label(page)) === 'Von allen gelesen', 'beide haben gelesen');

    // Lena schaltet ihre Bestätigung aus: sie zählt nicht mehr, "1 Person ohne Bestätigung"
    b.profilAendern(LENA.id, { share_read_receipts: false });
    await haken(page).click();
    await blatt(page).getByText('1 Person ohne Bestätigung').waitFor();
    assert.equal(await blatt(page).getByRole('listitem').count(), 1, 'nur Emanuel steht in der Liste');
    await blatt(page).getByRole('listitem', { name: /^Emanuel/ }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await label(page), 'Von allen gelesen', 'alle teilenden (nur Emanuel) haben gelesen');
    // … und schaltet sie wieder ein: ihr Zeiger wird neu geholt
    b.profilAendern(LENA.id, { share_read_receipts: true });
    await haken(page).click();
    await blatt(page).getByRole('listitem', { name: /^Lena/ }).waitFor();
    assert.equal(await blatt(page).getByRole('listitem').count(), 2);
    await page.keyboard.press('Escape');

    // Ich schalte meine eigene Bestätigung aus → ich sehe bei anderen nichts mehr
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const schalter = blatt(page).getByRole('switch', { name: /Lesebestätigung teilen/ });
    assert.equal(await schalter.isChecked(), true);
    await schalter.click();
    await warteBis(() => b.aufrufe.profil.some((a) => a.daten.share_read_receipts === false), 'share_read_receipts = false gespeichert');
    assert.deepEqual(b.aufrufe.profil.at(-1), { filter: { id: `eq.${NOAH.id}` }, daten: { share_read_receipts: false } });
    await foto(page, 'lesen-konto-schalter');
    await page.keyboard.press('Escape');
    await warteBis(async () => (await label(page)) === 'Gesendet', 'ohne eigene Bestätigung nur ✓');
    await haken(page).click();
    await blatt(page).getByText(/Du teilst deine Lesebestätigung nicht/).waitFor();
    assert.equal(await blatt(page).getByRole('listitem').count(), 0, 'keine Namen');
    await page.keyboard.press('Escape');
    // wieder einschalten: alles kommt zurück
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    await blatt(page).getByRole('switch', { name: /Lesebestätigung teilen/ }).click();
    await page.keyboard.press('Escape');
    await warteBis(async () => (await label(page)) === 'Von allen gelesen', '✓✓ kommt zurück');
    // Fehler beim Speichern: Schalter springt zurück, freundliche Meldung
    b.profilFehler = true;
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const s2 = blatt(page).getByRole('switch', { name: /Lesebestätigung teilen/ });
    await s2.click();
    await page.getByRole('alert').filter({ hasText: 'Speichern hat nicht geklappt.' }).waitFor();
    await warteBis(async () => await s2.isChecked(), 'Schalter springt zurück');
    ok('Teilen: andere aus/an, ich aus/an (nur ✓, kein Namen), Fehlerfall');
    await ctx.close();
  }

  // 3) Ankündigungen als Mitglied: Zahl für alle, keine Namen, "gelesen" = sichtbar
  {
    const b = daten();
    b.nachrichten = b.nachrichten.filter((m) => m.channel_id !== 'c-ankündigungen');
    const a1 = ank(b, EMANUEL, 'Erste Ankündigung\nmit mehreren\nZeilen\nzum Füllen', 300);
    for (let i = 0; i < 4; i++) ank(b, EMANUEL, `Füllnachricht ${i}\n${'blabla\n'.repeat(8)}`, 280 - i * 20);
    const letzte = ank(b, EMANUEL, 'Die neueste Ankündigung', 120);
    b.markRead(LENA.id, 'c-ankündigungen');
    b.ungelesen = { 'c-ankündigungen': 6 };
    const { ctx, page, probleme } = await oeffnen(b);
    await kanalOeffnen(page, 'ankündigungen');
    await zaehler(page, '1 von 2 gelesen').first().waitFor(); // Lena hat gelesen, ich noch nicht (Autor Emanuel zählt nicht mit)
    assert.equal(await verlauf(page).locator('.lese-stand').count(), 6, 'Zähler unter jeder Nachricht');
    assert.equal(await verlauf(page).locator('.haken').count(), 0, 'keine Haken in Ankündigungskanälen');
    assert.equal(await verlauf(page).locator('.wisch-hinweis--links').count(), 0, 'Mitglieder können Ankündigungen nicht "aufwischen" (keine Namen)');
    assert.equal(await verlauf(page).locator('.wisch-hinweis--rechts').count(), 6, 'Mitglieder können aber unter jeder Ankündigung antworten (Faden)');
    // Als gelesen gilt, was sichtbar war: unten angekommen → bis zur neuesten
    await warteBis(() => b.aufrufe.markRead.some((a) => a.cid === 'c-ankündigungen' && a.up_to === letzte.created_at), 'mark_read bis zur sichtbaren neuesten Nachricht');
    await zaehler(page, '2 von 2 gelesen').last().waitFor(); // eigene Zeile erzeugt ein Ereignis → Zahl live
    // Mitglieder sehen nur die Zahl: nicht anklickbar, kein "Wer hat gelesen?"
    assert.equal(await zaehler(page, 'von 2 gelesen').last().evaluate((n) => n.classList.contains('lese-stand--tippbar')), false);
    await zaehler(page, 'von 2 gelesen').last().click(); // fällt auf die Blase durch: normales Aktionsblatt, keine Namensliste
    await blatt(page).getByRole('button', { name: /Text kopieren/ }).waitFor();
    assert.equal(await blatt(page).getByRole('button', { name: /Wer hat gelesen/ }).count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'Wer hat gelesen?' }).count(), 0);
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });
    assert.deepEqual(b.aufrufe.leser, [], 'Namen werden gar nicht erst angefragt');
    await foto(page, 'lesen-ankuendigung-mitglied');

    // Neue lange Nachricht kommt an, während ich hochgescrollt bin: sie gilt erst als gelesen, wenn sie im Bild ist
    const v = verlauf(page);
    await v.evaluate((n) => { n.scrollTop = 0; });
    const vorher = b.aufrufe.markRead.length;
    const lang = b.fremdeNachricht({ channel_id: 'c-ankündigungen', author_id: EMANUEL.id, body: `Sehr wichtig!\n${'Zeile\n'.repeat(45)}Ende` });
    await page.getByRole('button', { name: /neue Nachricht/ }).waitFor();
    await page.waitForTimeout(900);
    assert.ok(b.aufrufe.markRead.slice(vorher).every((a) => !a.up_to || a.up_to < lang.created_at), 'ungesehene Nachricht nicht als gelesen gemeldet');
    // so weit scrollen, dass nur das obere Viertel der langen Nachricht im Bild ist → noch nicht gelesen
    await v.evaluate((n, id) => {
      const el = n.querySelector(`[data-id="${id}"]`); const vr = n.getBoundingClientRect(); const r = el.getBoundingClientRect();
      n.scrollTop += r.top - (vr.bottom - r.height * 0.15);
    }, lang.id);
    await page.waitForTimeout(900);
    assert.ok(b.aufrufe.markRead.slice(vorher).length >= 1, 'beim Scrollen wird bis zur letzten sichtbaren Nachricht gemeldet');
    assert.ok(b.aufrufe.markRead.slice(vorher).every((a) => a.up_to < lang.created_at), 'angeschnittene Nachricht zählt nicht');
    // ganz nach unten: jetzt ist sie im Bild
    await v.evaluate((n) => { n.scrollTop = n.scrollHeight; });
    await warteBis(() => b.aufrufe.markRead.some((a) => a.up_to === lang.created_at), 'jetzt gilt sie als gelesen');
    await zaehler(page, '1 von 2 gelesen').last().waitFor();
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Ankündigung (Mitglied): Zahl live, keine Namen, gelesen = sichtbar (angeschnitten zählt nicht)');
    await ctx.close();
  }

  // 4) Ankündigungen als Autor/Moderation: Namen und Uhrzeit, live
  {
    const b = daten(EMANUEL);
    b.nachrichten = b.nachrichten.filter((m) => m.channel_id !== 'c-ankündigungen');
    const eigene = ank(b, EMANUEL, 'Elternabend am Donnerstag', 90);
    const fremde = ank(b, LENA, 'Wer bringt Kuchen mit?', 60); // Autor ist Lena, ich bin Admin = Moderation
    const { ctx, page } = await oeffnen(b, { breit: true });
    await kanalOeffnen(page, 'ankündigungen');
    await zaehler(page, '0 von 2 gelesen').first().waitFor();
    b.markRead(LENA.id, 'c-ankündigungen', eigene.created_at);
    await zaehler(page, '1 von 2 gelesen').first().waitFor(); // Autor bekommt das Ereignis live
    const z = zaehler(page, '1 von 2 gelesen').first();
    assert.equal(await z.evaluate((n) => n.classList.contains('lese-stand--tippbar')), true);
    await z.click();
    await blatt(page).getByRole('heading', { name: 'Wer hat gelesen?' }).waitFor();
    const zeile = blatt(page).getByRole('listitem', { name: /^Lena, \d\d:\d\d Uhr$/ });
    await zeile.waitFor();
    b.markRead(NOAH.id, 'c-ankündigungen', eigene.created_at);
    await blatt(page).getByRole('listitem', { name: /^Noah/ }).waitFor(); // offenes Blatt führt sich nach
    assert.equal(await blatt(page).getByRole('listitem').count(), 2);
    await foto(page, 'lesen-namen-breit');
    await page.keyboard.press('Escape');
    // Moderation sieht die Namen auch bei fremden Ankündigungen (Autor Lena)
    const fz = verlauf(page).locator('.blase', { hasText: 'Wer bringt Kuchen mit?' }).locator('.lese-stand');
    assert.equal(await fz.evaluate((n) => n.classList.contains('lese-stand--tippbar')), true);
    await fz.click();
    await blatt(page).getByRole('listitem', { name: /^Emanuel/ }).waitFor(); // beim Öffnen des Kanals habe ich sie selbst gelesen
    assert.equal(await blatt(page).getByRole('listitem').count(), 1);
    await page.keyboard.press('Escape');
    // Fehler beim Laden der Namen: freundliche Meldung
    b.leserFehler = true;
    await z.click();
    await blatt(page).getByRole('alert').filter({ hasText: 'Die Liste konnte nicht geladen werden.' }).waitFor();
    await page.keyboard.press('Escape');
    // Tastatur: dieselbe Funktion über das Aktionsblatt
    await verlauf(page).locator('.blase__text', { hasText: 'Elternabend am Donnerstag' }).click();
    await blatt(page).getByRole('button', { name: /Wer hat gelesen/ }).waitFor();
    assert.ok(fremde.id);
    ok('Ankündigung (Autor/Moderation): Namen + Uhrzeit, live nachgeführt, Fehlertext');
    await ctx.close();
  }

  // 5) Dunkelmodus (Haken-Farben und Blatt)
  {
    const b = daten();
    b.markRead(LENA.id, 'c-allgemein');
    b.markRead(EMANUEL.id, 'c-allgemein');
    const { ctx, page } = await oeffnen(b, { dunkel: true });
    await kanalOeffnen(page, 'allgemein');
    await warteBis(async () => (await label(page)) === 'Von allen gelesen', '✓✓ farbig');
    await foto(page, 'lesen-dunkel');
    await haken(page).click();
    await blatt(page).getByText('Gelesen · 2').waitFor();
    await foto(page, 'lesen-blatt-dunkel');
    ok('Dunkelmodus');
    await ctx.close();
  }

  // 6) Wischen: nach links → "Gelesen von", nach rechts → Antworten (eigene und fremde Nachrichten)
  {
    const b = daten();
    b.markRead(LENA.id, 'c-allgemein');
    const { ctx, page, probleme } = await oeffnen(b);
    await kanalOeffnen(page, 'allgemein');
    await eigeneBlase(page).waitFor();
    const mitte = async (blase) => { await blase.scrollIntoViewIfNeeded(); const r = await blase.boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    const ziehen = async (blase, dx, dy = 0) => {
      const { x, y } = await mitte(blase);
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
      return { x: x + dx, y: y + dy };
    };
    const versatz = (blase) => blase.evaluate((n) => { const t = getComputedStyle(n.closest('.nachricht')).translate; return t === 'none' ? 0 : parseFloat(t); }); // die ganze Zeile folgt dem Finger
    const eigene = eigeneBlase(page);

    assert.equal(await eigene.evaluate((n) => getComputedStyle(n).touchAction), 'pan-y', 'senkrechtes Scrollen bleibt dem Browser');

    // Antippen öffnet weiter das Aktionsblatt (und nicht "Gelesen von")
    await eigene.click();
    await blatt(page).getByRole('button', { name: /Text kopieren/ }).waitFor();
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });

    // Zu kurz gezogen: federt zurück, nichts öffnet sich, auch kein Aktionsblatt
    await ziehen(eigene, -40);
    assert.ok((await versatz(eigene)) < -10, 'Blase folgt dem Finger');
    assert.equal(await eigene.evaluate((n) => n.classList.contains('blase--bereit')), false, 'Schwelle noch nicht erreicht');
    await page.mouse.up();
    await page.waitForTimeout(450);
    assert.equal(await blatt(page).count(), 0, 'zu kurz → keine Aktion, kein Aktionsblatt');
    assert.equal(await versatz(eigene), 0, 'Blase ist wieder an ihrem Platz');

    // Senkrecht ziehen = scrollen: keine Geste
    await ziehen(eigene, -6, -60);
    await page.mouse.up();
    assert.equal(await versatz(eigene), 0);
    assert.equal(await blatt(page).count(), 0);

    // Weit genug nach links: Hinweis erscheint, beim Loslassen öffnet sich "Gelesen von"
    await ziehen(eigene, -150);
    await warteBis(() => eigene.evaluate((n) => n.classList.contains('blase--bereit')), 'Schwelle erreicht');
    await foto(page, 'lesen-wischen');
    const hinweis = eigene.locator('xpath=..').locator('.wisch-hinweis--links');
    await warteBis(async () => (await hinweis.evaluate((n) => Number(getComputedStyle(n).opacity))) >= 0.9, 'Hinweis ist sichtbar');
    await page.mouse.up();
    await blatt(page).getByRole('heading', { name: 'Gelesen von' }).waitFor();
    await blatt(page).getByRole('listitem', { name: /^Lena/ }).waitFor();
    await blatt(page).getByText('Noch nicht gelesen · 1').waitFor();
    assert.equal(await blatt(page).getByRole('button', { name: /Text kopieren/ }).count(), 0, 'kein Aktionsblatt dazwischen');
    assert.equal(await eigene.evaluate((n) => n.style.transform), '', 'Blase zurückgesetzt');
    await foto(page, 'lesen-wischen-blatt');
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });

    // Fremde Nachricht: Autorin zählt als gelesen, Lena hat gelesen, Emanuel nicht
    const fremde = verlauf(page).locator('.blase', { hasText: 'Wer kommt heute zum Lernen?' }).first();
    await ziehen(fremde, -150);
    await page.mouse.up();
    await blatt(page).getByRole('heading', { name: 'Gelesen von' }).waitFor();
    await blatt(page).getByText('Gelesen · 2').waitFor(); // Emanuel (Autor) und Lena
    await blatt(page).getByRole('listitem', { name: /^Emanuel/ }).waitFor();
    assert.equal(await blatt(page).getByText(/Noch nicht gelesen/).count(), 0, 'niemand offen');
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });

    // Echte Berührung (Touch) – Browser darf die waagerechte Bewegung nicht übernehmen
    const cdp = await ctx.newCDPSession(page);
    const { x, y } = await mitte(eigene);
    const punkt = (px) => [{ x: px, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: punkt(x) });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: punkt(x - i * 18) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await blatt(page).getByRole('heading', { name: 'Gelesen von' }).waitFor();
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });

    // ---- Nach rechts ziehen = Antworten (ohne Gedrückthalten)
    const zeilenVersatz = (blase) => blase.evaluate((n) => { const t = getComputedStyle(n.closest('.nachricht')).translate; return t === 'none' ? 0 : parseFloat(t); });
    const banner = page.locator('.eingabe__banner');
    assert.equal(await banner.isHidden(), true, 'noch keine Antwort vorbereitet');

    // zu kurz: Zeile folgt dem Finger, federt zurück, keine Antwort
    await ziehen(fremde, 40);
    assert.ok((await zeilenVersatz(fremde)) > 10, 'Zeile folgt dem Finger nach rechts');
    assert.equal(await fremde.evaluate((n) => n.classList.contains('blase--bereit')), false, 'Schwelle noch nicht erreicht');
    await page.mouse.up();
    await page.waitForTimeout(500);
    assert.equal(await zeilenVersatz(fremde), 0, 'Zeile ist wieder an ihrem Platz');
    assert.equal(await banner.isHidden(), true, 'zu kurz → keine Antwort');
    assert.equal(await blatt(page).count(), 0, 'kein Aktionsblatt');

    // senkrecht = scrollen
    await ziehen(fremde, 6, -60);
    await page.mouse.up();
    assert.equal(await zeilenVersatz(fremde), 0);
    assert.equal(await banner.isHidden(), true);

    // weit genug: Hinweis "Antworten" erscheint, Loslassen bereitet die Antwort vor (Banner + Fokus im Eingabefeld)
    await ziehen(fremde, 150);
    await warteBis(() => fremde.evaluate((n) => n.classList.contains('blase--bereit')), 'Schwelle nach rechts erreicht');
    const hinweisR = fremde.locator('xpath=..').locator('.wisch-hinweis--rechts');
    await warteBis(async () => (await hinweisR.evaluate((n) => Number(getComputedStyle(n).opacity))) >= 0.9, 'Hinweis "Antworten" ist sichtbar');
    assert.equal(await fremde.locator('xpath=..').locator('.wisch-hinweis--links').evaluate((n) => Number(getComputedStyle(n).opacity)), 0, 'der andere Hinweis bleibt unsichtbar');
    await foto(page, 'wischen-antworten');
    await page.mouse.up();
    await banner.waitFor();
    assert.match(await banner.innerText(), /Antwort an Emanuel[\s\S]*Wer kommt heute zum Lernen\?/);
    assert.equal(await blatt(page).count(), 0, 'kein Aktionsblatt dazwischen');
    await warteBis(async () => (await zeilenVersatz(fremde)) === 0, 'Zeile zurückgesetzt');
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('eingabe__feld')), true, 'Fokus im Eingabefeld');
    await page.getByLabel('Nachricht schreiben').fill('Bin dabei!');
    await page.getByRole('button', { name: 'Senden' }).click();
    await verlauf(page).locator('.zitat', { hasText: 'Wer kommt heute zum Lernen?' }).last().waitFor();
    await warteBis(() => banner.isHidden(), 'Banner weg nach dem Senden');

    // eigene Nachricht, echte Berührung (Touch)
    {
      const { x: tx, y: ty } = await mitte(eigene);
      const pkt = (px) => [{ x: px, y: ty, id: 1 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pkt(tx - 60) });
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pkt(tx - 60 + i * 18) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await banner.waitFor();
      assert.match(await banner.innerText(), /Antwort an Noah/);
      await banner.getByRole('button', { name: 'Abbrechen' }).click();
      await banner.waitFor({ state: 'hidden' });
    }

    // Hinweise für beide Richtungen sind da, Antippen öffnet weiter das Aktionsblatt
    assert.equal(await eigene.locator('xpath=..').locator('.wisch-hinweis').count(), 2);
    await fremde.click();
    await blatt(page).getByRole('button', { name: /Antworten/ }).waitFor();
    await page.keyboard.press('Escape');
    await blatt(page).waitFor({ state: 'detached' });

    // Eine gelöschte Nachricht hat keine Geste
    assert.equal(await verlauf(page).locator('.nachricht:has(.blase__text--geloescht) .wisch-hinweis').count(), 0);
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Wischen: links → "Gelesen von", rechts → Antworten; zu kurz → zurück, senkrecht = Scrollen, weit genug → Aktion (Maus und Touch), eigene und fremde Nachrichten');
    await ctx.close();
  }
  console.log('\nALLE LESEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
