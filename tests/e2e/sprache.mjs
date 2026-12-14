// Ende-zu-Ende-Test: Sprachnachrichten – aufnehmen, senden, abspielen, löschen.
// Chromium bekommt ein künstliches Mikrofon (--use-fake-device-for-media-stream); das nachgebaute Supabase
// kennt Storage (Upload, signierte Links mit Range, Löschen) und liefert bei delete_message den Dateipfad.
// Start: node tests/e2e/sprache.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
process.env.KF_MIKROFON = '1'; // muss vor dem Laden der Umgebung stehen
const { EMANUEL, LENA, NOAH, csp, daten, foto, ok, oeffnen, beenden, verlauf } = await import('./umgebung.mjs');

let fehler = 0;
const warteBis = async (fn, text, ms = 10000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 60)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};

// Läuft in der Seite, bevor die App startet: merkt sich Mikrofon-Streams und Audio-Elemente,
// und kann getUserMedia auf Wunsch scheitern lassen (window.__mikFehler = 'NotAllowedError' …).
function seitenSpion() {
  window.__streams = [];
  window.__audios = [];
  const md = navigator.mediaDevices;
  const orig = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    if (window.__mikFehler) throw new DOMException('Test', window.__mikFehler);
    const s = await orig(c);
    window.__streams.push(s);
    return s;
  };
  const A = window.Audio;
  window.Audio = function Audio(...a) { const x = new A(...a); window.__audios.push(x); return x; };
}
const oeffneMitSpion = (b, opt = {}) => oeffnen(b, { ...opt, vorStart: ({ page }) => page.addInitScript(seitenSpion) });
const mikroFrei = (page) => page.evaluate(() => window.__streams.length > 0 && window.__streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended')));
const mikroOffen = (page) => page.evaluate(() => window.__streams.some((s) => s.getTracks().some((t) => t.readyState === 'live')));
const spielend = (page) => page.evaluate(() => window.__audios.filter((a) => !a.paused).length);

const mikro = (page) => page.getByRole('button', { name: 'Sprachnachricht aufnehmen' });
const senden = (page) => page.getByRole('button', { name: 'Senden', exact: true });
const leiste = (page) => page.getByRole('group', { name: 'Sprachaufnahme' });
const aufnahmeSenden = (page) => page.getByRole('button', { name: 'Aufnahme senden' });
const blatt = (page) => page.getByRole('dialog');
const kanalOeffnen = async (page, name) => { await page.getByRole('link', { name: new RegExp(name) }).click(); await verlauf(page).waitFor(); };
const sprachen = (page) => verlauf(page).locator('.sprache');
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

try {
  // 1) Aufnehmen → Senden → erscheint live → abspielen (auch die echte MediaRecorder-Datei)
  {
    const b = daten();
    const { ctx, page, probleme } = await oeffneMitSpion(b);
    await kanalOeffnen(page, 'allgemein');
    await mikro(page).waitFor();
    assert.equal(await senden(page).count(), 0, 'bei leerem Feld nur das Mikrofon');
    await page.getByLabel('Nachricht schreiben').fill('Hallo');
    await senden(page).waitFor();
    assert.equal(await mikro(page).count(), 0, 'mit Text nur "Senden"');
    await page.getByLabel('Nachricht schreiben').fill('');
    await mikro(page).waitFor();

    await mikro(page).click();
    await leiste(page).waitFor();
    assert.equal(await mikroOffen(page), true, 'Mikrofon ist offen');
    await warteBis(async () => (await leiste(page).locator('.aufnahme__zeit').innerText()) === '0:02', 'Zeit läuft');
    await warteBis(() => leiste(page).locator('.pegel__balken').evaluateAll((ns) => ns.some((n) => n.style.getPropertyValue('--h') !== '' && n.style.getPropertyValue('--h') !== '8')), 'Pegel bewegt sich');
    await foto(page, 'sprache-aufnahme');

    // Pausieren: Zeit steht, Fortsetzen: läuft weiter
    await leiste(page).getByRole('button', { name: 'Pausieren' }).click();
    await leiste(page).getByRole('button', { name: 'Aufnahme fortsetzen' }).waitFor();
    const stand = await leiste(page).locator('.aufnahme__zeit').innerText();
    await page.waitForTimeout(1300);
    assert.equal(await leiste(page).locator('.aufnahme__zeit').innerText(), stand, 'Pause hält die Zeit an');
    await leiste(page).getByRole('button', { name: 'Aufnahme fortsetzen' }).click();
    await leiste(page).getByRole('button', { name: 'Pausieren' }).waitFor();
    await page.waitForTimeout(600);

    await aufnahmeSenden(page).click();
    await sprachen(page).first().waitFor();
    await warteBis(() => b.aufrufe.eingefuegt.some((m) => m.kind === 'voice'), 'Nachricht eingefügt');
    const up = b.aufrufe.upload.at(-1);
    assert.match(up.pfad, new RegExp(`^${NOAH.id}/c-allgemein/${UUID}\\.(webm|m4a|ogg)$`), 'Pfad <ich>/<kanal>/<uuid>.<endung>');
    assert.match(up.mime, /^audio\/(webm|mp4|ogg)$/);
    const m = b.aufrufe.eingefuegt.find((x) => x.kind === 'voice');
    assert.equal(m.attachment_path, up.pfad);
    assert.equal(m.attachment_mime, up.mime);
    assert.equal(m.channel_id, 'c-allgemein');
    assert.equal(m.reply_to ?? null, null);
    assert.ok(m.duration_ms >= 2000 && m.duration_ms <= 7000, `Dauer ohne Pause gerechnet: ${m.duration_ms}`);
    assert.ok(m.waveform.length >= 1 && m.waveform.length <= 120, 'Wellenform ≤ 120 Werte');
    assert.ok(m.waveform.every((w) => Number.isInteger(w) && w >= 0 && w <= 100), 'Werte 0–100');
    assert.equal(await leiste(page).isHidden(), true);
    await mikro(page).waitFor();
    await warteBis(() => mikroFrei(page), 'Mikrofon nach dem Senden freigegeben');
    assert.equal(await mikroOffen(page), false);

    // abspielen: die Datei kommt über einen signierten Link, Position läuft, Vorspulen geht
    const eigene = sprachen(page).last();
    await eigene.getByRole('button', { name: 'Abspielen' }).click();
    await eigene.getByRole('button', { name: 'Pausieren' }).waitFor();
    assert.deepEqual(b.aufrufe.signiert, [up.pfad], 'Link erst beim Abspielen geholt');
    const slider = eigene.getByRole('slider', { name: 'Position in der Sprachnachricht' });
    await warteBis(async () => Number(await slider.getAttribute('aria-valuenow')) >= 1, 'Position läuft');
    assert.ok(await page.evaluate(() => Number.isFinite(window.__audios.at(-1).duration)), 'Dauer der MediaRecorder-Datei wurde bestimmt');
    await eigene.getByRole('button', { name: 'Pausieren' }).click();
    await slider.focus();
    await page.keyboard.press('Home');
    await warteBis(async () => (await slider.getAttribute('aria-valuenow')) === '0', 'Home spult an den Anfang');
    await page.keyboard.press('End');
    await warteBis(async () => Number(await slider.getAttribute('aria-valuenow')) >= 2, 'End spult ans Ende');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    await foto(page, 'sprache-eigene');
    ok('Aufnehmen: Mikro statt Senden, Pegel, Pause, Senden (Pfad, Dauer, Wellenform), Mikro frei, Abspielen der echten Datei');

    // Löschen: Datei verschwindet auch im Storage
    await eigene.locator('xpath=ancestor::*[contains(@class,"blase")]').locator('time').click();
    await blatt(page).getByRole('button', { name: /Löschen/ }).click();
    await blatt(page).getByRole('button', { name: 'Löschen', exact: true }).click();
    await verlauf(page).getByText('Diese Nachricht wurde gelöscht.').waitFor();
    await warteBis(() => b.aufrufe.entfernt.includes(up.pfad), 'Datei im Storage entfernt');
    assert.equal(b.speicher.has(up.pfad), false);
    assert.equal(await sprachen(page).count(), 0, 'Player ist weg');
    ok('Löschen: delete_message liefert den Pfad, der Browser entfernt die Datei');
    await ctx.close();
  }

  // 2) Abbrechen und zu kurze Aufnahmen: nichts wird gesendet, Mikrofon wird freigegeben
  {
    const b = daten();
    const { ctx, page } = await oeffneMitSpion(b);
    await kanalOeffnen(page, 'allgemein');
    await mikro(page).click();
    await leiste(page).waitFor();
    await page.waitForTimeout(800);
    await leiste(page).getByRole('button', { name: 'Aufnahme verwerfen' }).click();
    await leiste(page).waitFor({ state: 'hidden' });
    await mikro(page).waitFor();
    await warteBis(() => mikroFrei(page), 'Mikrofon nach Abbrechen frei');
    assert.deepEqual([b.aufrufe.upload.length, b.aufrufe.eingefuegt.length], [0, 0], 'Abbrechen sendet nichts');

    await mikro(page).click();
    await leiste(page).waitFor();
    await aufnahmeSenden(page).click(); // sofort: unter einer Sekunde
    await page.getByRole('alert').filter({ hasText: /Zu kurz/ }).waitFor();
    await leiste(page).waitFor({ state: 'hidden' });
    await warteBis(() => mikroFrei(page), 'Mikrofon nach zu kurzer Aufnahme frei');
    assert.deepEqual([b.aufrufe.upload.length, b.aufrufe.eingefuegt.length], [0, 0], 'zu kurze Aufnahme wird verworfen');
    ok('Abbrechen und < 1 s: nichts gesendet, Hinweis, Mikrofon frei');
    await ctx.close();
  }

  // 3) Zeitlimit: Warnung bei 9:30, automatisch Stopp bei 10:00, danach senden oder verwerfen
  {
    const b = daten();
    const { ctx, page } = await oeffneMitSpion(b);
    await kanalOeffnen(page, 'allgemein');
    await page.clock.install();
    await mikro(page).click();
    await leiste(page).waitFor();
    await page.clock.fastForward(570_000);
    await page.getByText('Noch 30 Sekunden – dann stoppt die Aufnahme.').first().waitFor();
    assert.equal(await leiste(page).locator('.aufnahme__zeit').innerText(), '9:30');
    assert.equal(await leiste(page).evaluate((n) => n.classList.contains('aufnahme--warnung')), true);
    await page.clock.fastForward(30_000);
    await leiste(page).getByText('Zeitlimit erreicht').waitFor();
    assert.equal(await leiste(page).locator('.aufnahme__zeit').innerText(), '10:00');
    assert.equal(await leiste(page).getByRole('button', { name: /Pausieren/ }).count(), 0, 'nach dem Limit gibt es nichts mehr zu pausieren');
    await warteBis(() => mikroFrei(page), 'Mikrofon nach automatischem Stopp frei');
    await aufnahmeSenden(page).click();
    await warteBis(() => b.aufrufe.eingefuegt.some((m) => m.kind === 'voice'), 'Limit-Aufnahme gesendet');
    const m = b.aufrufe.eingefuegt.find((x) => x.kind === 'voice');
    assert.equal(m.duration_ms, 600000, 'genau 10 Minuten, die Obergrenze der Datenbank');
    assert.ok(m.waveform.length <= 120);
    ok('Zeitlimit: Hinweis bei 9:30, Stopp bei 10:00, Senden mit duration_ms = 600000');
    await ctx.close();
  }

  // 4) Fehler: Berechtigung verweigert, kein Mikrofon – die App bleibt benutzbar
  {
    const b = daten();
    const { ctx, page } = await oeffneMitSpion(b);
    await kanalOeffnen(page, 'allgemein');
    await page.evaluate(() => { window.__mikFehler = 'NotAllowedError'; });
    await mikro(page).click();
    await page.getByRole('alert').filter({ hasText: 'Der Zugriff auf das Mikrofon ist blockiert' }).waitFor();
    assert.equal(await leiste(page).isHidden(), true);
    assert.equal(await mikro(page).isEnabled(), true, 'Knopf bleibt bedienbar');
    await page.evaluate(() => { window.__mikFehler = 'NotFoundError'; });
    await mikro(page).click();
    await page.getByRole('alert').filter({ hasText: 'kein Mikrofon gefunden' }).waitFor();
    // Text schreiben geht weiter
    await page.getByLabel('Nachricht schreiben').fill('Dann eben getippt');
    await senden(page).click();
    await verlauf(page).getByText('Dann eben getippt').waitFor();
    ok('Berechtigung verweigert / kein Mikrofon: verständliche Meldung, Text senden geht weiter');
    await ctx.close();
  }

  // 5) Senden schlägt fehl: Wiederholen; Einfügen schlägt fehl → hochgeladene Datei wird wieder gelöscht
  {
    const b = daten();
    const { ctx, page } = await oeffneMitSpion(b);
    await kanalOeffnen(page, 'allgemein');
    const aufnehmen = async () => { await mikro(page).click(); await leiste(page).waitFor(); await page.waitForTimeout(1300); };
    await aufnehmen();
    b.uploadFehler = 413;
    await aufnahmeSenden(page).click();
    await leiste(page).getByRole('alert').filter({ hasText: 'Die Aufnahme ist zu groß.' }).waitFor();
    assert.equal(await mikroOffen(page), false, 'Mikrofon ist beim Fehler schon frei');
    b.uploadFehler = null;
    await leiste(page).getByRole('button', { name: 'Wiederholen' }).click();
    await sprachen(page).first().waitFor();
    assert.equal(b.aufrufe.eingefuegt.filter((m) => m.kind === 'voice').length, 1);

    await aufnehmen();
    b.einfuegeFehler = true;
    await aufnahmeSenden(page).click();
    await leiste(page).getByRole('alert').filter({ hasText: 'Senden hat nicht geklappt.' }).waitFor();
    const waise = b.aufrufe.upload.at(-1).pfad;
    await warteBis(() => b.aufrufe.entfernt.includes(waise), 'hochgeladene Datei nach fehlgeschlagenem Einfügen wieder gelöscht');
    assert.equal(b.speicher.has(waise), false, 'keine Waise im Speicher');
    b.einfuegeFehler = false;
    await leiste(page).getByRole('button', { name: 'Wiederholen' }).click();
    await warteBis(async () => (await sprachen(page).count()) === 2, 'zweiter Versuch klappt');
    assert.notEqual(b.aufrufe.upload.at(-1).pfad, waise, 'neuer Versuch = neuer Pfad');
    await aufnehmen();
    await leiste(page).getByRole('button', { name: 'Aufnahme verwerfen' }).click();
    ok('Fehlerfälle: zu groß → Wiederholen; Einfügen scheitert → Datei wieder gelöscht, Wiederholen klappt');
    await ctx.close();
  }

  // 6) Abspielen: Wellenform, Tempo, nur eine gleichzeitig, Vorspulen, Zustand überlebt das Neuzeichnen
  {
    const b = daten();
    const a1 = b.sprachnachricht({ von: LENA, dauerMs: 4000, minuten: 6 });
    const a2 = b.sprachnachricht({ von: EMANUEL, dauerMs: 4000, minuten: 5 });
    const { ctx, page } = await oeffneMitSpion(b);
    await kanalOeffnen(page, 'allgemein');
    await sprachen(page).nth(1).waitFor();
    assert.equal(await sprachen(page).count(), 2);
    assert.equal(await sprachen(page).first().locator('.sprache__balken').count(), 48, 'Wellenform aus den Daten');
    assert.equal(await sprachen(page).first().locator('.sprache__zeit').innerText(), '0:04');
    assert.equal(await verlauf(page).getByRole('slider').count(), 2);
    assert.deepEqual(b.aufrufe.signiert, [], 'ohne Abspielen kein Link');
    const [p1, p2] = [sprachen(page).nth(0), sprachen(page).nth(1)];

    await p1.getByRole('button', { name: 'Abspielen' }).click();
    await p1.getByRole('button', { name: 'Pausieren' }).waitFor();
    await warteBis(async () => (await p1.locator('.sprache__balken--an').count()) >= 3, 'Fortschritt färbt Balken ein');
    assert.match(await p1.locator('.sprache__zeit').innerText(), /^−0:0[1-4]$/, 'Restzeit läuft');
    await foto(page, 'sprache-abspielen');

    // zweite Nachricht startet → die erste stoppt
    await p2.getByRole('button', { name: 'Abspielen' }).click();
    await p2.getByRole('button', { name: 'Pausieren' }).waitFor();
    await p1.getByRole('button', { name: 'Abspielen' }).waitFor();
    assert.equal(await spielend(page), 1, 'nur eine Nachricht gleichzeitig');

    // Tempo 1× → 1,5× → 2× → 1×
    const tempo = p2.getByRole('button', { name: /Geschwindigkeit/ });
    assert.equal((await tempo.innerText()).trim(), '1×');
    await tempo.click();
    assert.equal((await tempo.innerText()).trim(), '1,5×');
    assert.equal(await page.evaluate(() => window.__audios.find((a) => !a.paused).playbackRate), 1.5);
    await tempo.click();
    assert.equal((await tempo.innerText()).trim(), '2×');
    assert.equal(await page.evaluate(() => window.__audios.find((a) => !a.paused).playbackRate), 2);

    // Der Verlauf wird neu gezeichnet (neue Nachricht) – die Wiedergabe läuft weiter
    b.fremdeNachricht({ channel_id: 'c-allgemein', author_id: LENA.id, body: 'Mitten im Abspielen' });
    await verlauf(page).getByText('Mitten im Abspielen').waitFor();
    await sprachen(page).nth(1).getByRole('button', { name: 'Pausieren' }).waitFor();
    assert.equal(await spielend(page), 1);
    assert.equal((await sprachen(page).nth(1).getByRole('button', { name: /Geschwindigkeit/ }).innerText()).trim(), '2×', 'Tempo bleibt für die Sitzung');

    // bis zum Ende (2× → ~2 s): zurück auf Anfang, Knopf wieder "Abspielen"
    await sprachen(page).nth(1).getByRole('button', { name: 'Abspielen' }).waitFor({ timeout: 8000 });
    assert.equal(await spielend(page), 0);
    assert.equal(await sprachen(page).nth(1).getByRole('slider').getAttribute('aria-valuenow'), '0');
    await sprachen(page).nth(1).getByRole('button', { name: /Geschwindigkeit/ }).click(); // zurück auf 1×

    // Pause merkt die Position; Vorspulen per Tippen auf die Wellenform und per Tastatur
    const q1 = sprachen(page).nth(0);
    await q1.getByRole('button', { name: 'Abspielen' }).click();
    await q1.getByRole('button', { name: 'Pausieren' }).waitFor();
    await q1.getByRole('button', { name: 'Pausieren' }).click();
    const sl = q1.getByRole('slider');
    const box = await sl.boundingBox();
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
    await warteBis(async () => (await sl.getAttribute('aria-valuenow')) === '3', 'Tippen auf 75 % springt auf 0:03');
    assert.equal(await sl.getAttribute('aria-valuetext'), '0:03 von 0:04');
    await sl.focus();
    await page.keyboard.press('ArrowLeft');
    await warteBis(async () => (await sl.getAttribute('aria-valuenow')) === '0', 'Pfeil links: 5 s zurück');
    assert.equal(await blatt(page).count(), 0, 'Bedienen des Players öffnet nicht das Aktionsblatt');
    // Der signierte Link wird pro Datei nur einmal geholt
    assert.deepEqual([...b.aufrufe.signiert].sort(), [a1.attachment_path, a2.attachment_path].sort());
    ok('Abspielen: Wellenform, Restzeit, nur eine gleichzeitig, Tempo 1×/1,5×/2×, überlebt Neuzeichnen, Ende, Vorspulen (Tippen/Tastatur), Link nur einmal');

    // Löschen während des Abspielens beendet die Wiedergabe
    await q1.getByRole('button', { name: 'Abspielen' }).click();
    await q1.getByRole('button', { name: 'Pausieren' }).waitFor();
    b.nachrichten.find((m) => m.id === a1.id); // (Lena löscht ihre Nachricht – als Admin geht das nur für Emanuel, darum live melden)
    Object.assign(a1, { body: null, deleted_at: new Date().toISOString(), attachment_path: null, duration_ms: null, waveform: null });
    b.push('messages', 'UPDATE', a1);
    await verlauf(page).getByText('Diese Nachricht wurde gelöscht.').waitFor();
    await warteBis(async () => (await spielend(page)) === 0, 'Wiedergabe der gelöschten Nachricht gestoppt');
    ok('Gelöschte Nachricht: Platzhalter, Wiedergabe endet');
    await ctx.close();
  }

  // 7) Zitat und Antwort-Banner zeigen "🎤 Sprachnachricht (0:04)"
  {
    const b = daten();
    b.sprachnachricht({ von: LENA, dauerMs: 4000, minuten: 6 });
    const { ctx, page } = await oeffneMitSpion(b);
    await kanalOeffnen(page, 'allgemein');
    await sprachen(page).first().waitFor();
    await verlauf(page).locator('.blase', { has: page.locator('.sprache') }).locator('time').click();
    await blatt(page).getByRole('button', { name: /Antworten/ }).click();
    await page.getByText('Antwort an Lena').waitFor();
    await page.locator('.eingabe__banner').getByText('🎤 Sprachnachricht (0:04)').waitFor();
    await page.getByLabel('Nachricht schreiben').fill('Danke für die Info');
    await senden(page).click();
    await verlauf(page).getByText('Danke für die Info').waitFor();
    const z = verlauf(page).locator('.zitat', { hasText: 'Sprachnachricht' });
    assert.match(await z.innerText(), /Lena\s+🎤 Sprachnachricht \(0:04\)/);
    await warteBis(() => page.locator('.eingabe__banner').isHidden(), 'Banner weg nach dem Senden');
    ok('Zitat und Antwort-Banner: "🎤 Sprachnachricht (0:04)"');

    // Antwort mit eigener Sprachnachricht: reply_to wird mitgeschickt
    await verlauf(page).locator('.blase', { has: page.locator('.sprache') }).locator('time').click();
    await blatt(page).getByRole('button', { name: /Antworten/ }).click();
    await mikro(page).click();
    await leiste(page).waitFor();
    await page.waitForTimeout(1300);
    await aufnahmeSenden(page).click();
    await warteBis(() => b.aufrufe.eingefuegt.some((m) => m.kind === 'voice'), 'Sprach-Antwort gesendet');
    assert.equal(b.aufrufe.eingefuegt.find((m) => m.kind === 'voice').reply_to, b.nachrichten.find((m) => m.kind === 'voice' && m.author_id === LENA.id).id);
    await warteBis(() => page.locator('.eingabe__banner').isHidden(), 'Banner weg nach dem Senden');
    ok('Sprach-Antwort sendet reply_to mit');
    await ctx.close();
  }

  // 8) Kein Mikrofon bei Stummschaltung und in Kanälen ohne Schreibrecht; Aufnahme endet beim Kanalwechsel
  {
    const b = daten();
    b.leute.find((p) => p.id === NOAH.id).muted_until = new Date(Date.now() + 3600_000).toISOString();
    const { ctx, page } = await oeffneMitSpion(b);
    await kanalOeffnen(page, 'allgemein');
    await page.getByText(/Du bist stummgeschaltet/).waitFor();
    assert.equal(await mikro(page).isVisible(), false, 'stumm: kein Mikrofonknopf');
    await ctx.close();
  }
  {
    const b = daten();
    const { ctx, page } = await oeffneMitSpion(b, { breit: true }); // breit: beide Spalten sichtbar
    await kanalOeffnen(page, 'ankündigungen');
    await page.getByText('Hier schreiben nur Admins.').waitFor();
    assert.equal(await mikro(page).isVisible(), false, 'nur lesen: kein Mikrofonknopf');
    await page.getByRole('link', { name: /allgemein/ }).click();
    await mikro(page).click();
    await leiste(page).waitFor();
    assert.equal(await mikroOffen(page), true);
    await page.getByRole('link', { name: /hausaufgaben/ }).click();
    await page.getByRole('heading', { name: '# hausaufgaben' }).waitFor();
    await warteBis(() => mikroFrei(page), 'Kanalwechsel gibt das Mikrofon frei');
    assert.deepEqual([b.aufrufe.upload.length, b.aufrufe.eingefuegt.length], [0, 0]);
    await mikro(page).waitFor();
    ok('Stumm/nur lesen: kein Mikrofonknopf; Kanalwechsel verwirft die Aufnahme und gibt das Mikrofon frei');
    await ctx.close();
  }

  // 9) Dunkelmodus und breite Ansicht (Fotos prüfen)
  {
    const b = daten();
    b.sprachnachricht({ von: LENA, dauerMs: 23000, minuten: 6 });
    b.sprachnachricht({ von: NOAH, dauerMs: 61000, minuten: 4 });
    const { ctx, page, probleme } = await oeffneMitSpion(b, { dunkel: true, breit: true });
    await kanalOeffnen(page, 'allgemein');
    await sprachen(page).nth(1).waitFor();
    await sprachen(page).first().getByRole('button', { name: 'Abspielen' }).click();
    await warteBis(async () => (await sprachen(page).first().locator('.sprache__balken--an').count()) >= 4, 'Fortschritt');
    await mikro(page).click();
    await leiste(page).waitFor();
    await page.waitForTimeout(1500);
    await foto(page, 'sprache-breit-dunkel');
    await leiste(page).getByRole('button', { name: 'Aufnahme verwerfen' }).click();
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Dunkelmodus und breite Ansicht');
    await ctx.close();
  }
  console.log('\nALLE SPRACH-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 20).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
