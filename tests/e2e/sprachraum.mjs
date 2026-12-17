// Ende-zu-Ende-Test: Sprachkanäle (Schritt 10) – beitreten, hören, stummschalten, verlassen, Moderation.
// Chromium bekommt ein künstliches Mikrofon (--use-fake-device-for-media-stream). Zwei bis drei angemeldete Personen
// (je ein eigenes nachgebautes Supabase, aber gemeinsame Presence/Broadcast über `hub`) verbinden sich wirklich per WebRTC
// über Host-Kandidaten – ohne STUN, im selben Browser.
// Start: node tests/e2e/sprachraum.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
process.env.KF_MIKROFON = '1'; // muss vor dem Laden der Umgebung stehen
const { EMANUEL, KANAL, LENA, NOAH, csp, daten, foto, ok, oeffnen, beenden } = await import('./umgebung.mjs');
const { hub } = await import('./fake-supabase.mjs');

let fehler = 0;
const warteBis = async (fn, text, ms = 15000) => {
  const ende = Date.now() + ms;
  while (Date.now() < ende) { if (await fn()) return; await new Promise((r) => setTimeout(r, 80)); }
  assert.fail(`Zeitüberschreitung: ${text}`);
};

const SPRECH = 'c-sprechzimmer';
const mitSprachkanal = (b) => { b.kanaele.push(KANAL('sprechzimmer', 4, { kind: 'voice', topic: 'Zum Quatschen' })); return b; };
const liste = (page) => page.getByRole('navigation', { name: 'Kanäle' });
const leiste = (page) => page.locator('.voice-leiste');
const karten = (page) => page.locator('.sprachraum__karten .raumkarte');
const oeffneRaum = async (page) => {
  await liste(page).getByRole('link', { name: /sprechzimmer/ }).click();
  await page.getByRole('heading', { name: 'sprechzimmer' }).waitFor();
};
const beitreten = async (page) => {
  await page.getByRole('button', { name: 'Beitreten' }).click();
  await karten(page).first().waitFor();
};
const audios = (page) => page.locator('#sprachraum-audio audio').count();
const verbunden = async (page, n) => warteBis(async () => (await audios(page)) === n && (await page.locator('.raumkarte__zustand:not([hidden])').count()) === 0, `${n} Leitung(en) stehen`);

try {
  // ---------------------------------------------------------------- Seitenleiste, Beitreten, Hören
  {
    const bn = mitSprachkanal(daten(NOAH));
    const bl = mitSprachkanal(daten(LENA));
    const n = await oeffnen(bn, { breit: true });
    const l = await oeffnen(bl, { breit: true });

    await liste(n.page).getByText('Sprachkanäle', { exact: true }).waitFor();
    await liste(n.page).getByRole('link', { name: /sprechzimmer/ }).waitFor();
    ok('Sprachkanal steht in einer eigenen Gruppe der Kanalliste');

    await oeffneRaum(n.page);
    await n.page.getByText('Noch niemand im Raum').waitFor();
    assert.equal(await leiste(n.page).count(), 1);
    assert.equal(await leiste(n.page).isHidden(), true, 'Leiste erst nach dem Beitritt');
    assert.ok(bn.aufrufe.voiceBeitritt?.length, 'privater Realtime-Kanal geöffnet (Vorschau der Presence)');
    assert.ok(bn.aufrufe.voiceBeitritt.every((x) => x.privat), 'nur private Kanäle');
    ok('Raum ohne Beitritt: leer, keine Leiste, privater Presence-Kanal');

    await beitreten(n.page);
    await leiste(n.page).waitFor();
    await leiste(n.page).getByText('Verbunden: sprechzimmer').waitFor();
    await n.page.locator('.sprachraum__karten .raumkarte', { hasText: 'Noah (du)' }).waitFor();
    await foto(n.page, 'sprachraum-allein');
    ok('Beitreten: Leiste „Verbunden“, eigene Karte');

    // Lena sieht Noah schon in der Liste, ohne selbst beigetreten zu sein
    await l.page.locator('.kanal__sprecher .sprecher', { hasText: 'Noah' }).waitFor();
    assert.equal(await l.page.locator('#sprachraum-audio audio').count(), 0, 'Lena hört nichts, solange sie nicht im Raum ist');
    assert.equal(await leiste(l.page).isHidden(), true);
    ok('Presence: Teilnehmer erscheinen in der Seitenleiste, auch ohne Beitritt');

    await oeffneRaum(l.page);
    await l.page.locator('.sprachraum__karten .raumkarte', { hasText: 'Noah' }).waitFor();
    await beitreten(l.page);
    await warteBis(async () => (await karten(n.page).count()) === 2 && (await karten(l.page).count()) === 2, 'beide sehen zwei Karten');
    await verbunden(n.page, 1);
    await verbunden(l.page, 1);
    const stand = (page) => page.evaluate(() => [...document.querySelectorAll('#sprachraum-audio audio')].map((a) => ({ strom: !!a.srcObject, spuren: a.srcObject?.getAudioTracks().length, aktiv: a.srcObject?.active })));
    assert.deepEqual(await stand(n.page), [{ strom: true, spuren: 1, aktiv: true }]);
    assert.deepEqual(await stand(l.page), [{ strom: true, spuren: 1, aktiv: true }]);
    ok('Zwei Personen: WebRTC-Verbindung steht, Ton kommt als Strom an');

    // Sprechanzeige: das künstliche Mikrofon piept regelmäßig
    await warteBis(() => l.page.locator('.sprachraum__karten .raumkarte--spricht', { hasText: 'Noah' }).count(), 'Ring um Noah bei Lena', 20000);
    await warteBis(() => l.page.locator('.sprecher--spricht').count(), 'Ring in der Seitenleiste', 20000);
    ok('Sprechanzeige: Ring um die Person, die gerade Ton sendet');

    // Stummschalten (Mikrofon)
    await n.page.getByRole('button', { name: 'Mikrofon', exact: true }).click();
    await l.page.locator('.raumkarte--stumm', { hasText: 'Noah' }).waitFor();
    await l.page.locator('.sprecher', { hasText: 'Noah' }).locator('.sprecher__symbol').waitFor();
    await l.page.waitForTimeout(1200);
    assert.equal(await l.page.locator('.raumkarte--spricht', { hasText: 'Noah' }).count(), 0, 'stumm → kein Ring');
    assert.equal(await n.page.getByRole('button', { name: 'Stumm', exact: true }).getAttribute('aria-pressed'), 'true');
    await foto(l.page, 'sprachraum-zwei');
    ok('Stummschalten: Symbol bei den anderen, kein Sprechring mehr');

    // Taub: Ton aus, Mikrofon auch
    await n.page.getByRole('button', { name: 'Ton', exact: true }).click();
    await warteBis(() => n.page.evaluate(() => [...document.querySelectorAll('#sprachraum-audio audio')].every((a) => a.muted)), 'Noah hört nichts mehr');
    await l.page.locator('.raumkarte', { hasText: 'Noah' }).locator('.raumkarte__symbol').waitFor();
    await n.page.getByRole('button', { name: 'Taub', exact: true }).click(); // wieder an
    await warteBis(() => n.page.evaluate(() => [...document.querySelectorAll('#sprachraum-audio audio')].every((a) => !a.muted)), 'Ton wieder an');
    ok('Taub: Ton aus (und wieder an)');

    // Lautstärke je Person
    await l.page.locator('.raumkarte', { hasText: 'Noah' }).getByRole('button').click();
    const regler = l.page.getByLabel('Lautstärke von dieser Person (nur für dich)');
    await regler.fill('40');
    await warteBis(() => l.page.evaluate(() => Math.abs(document.querySelector('#sprachraum-audio audio').volume - 0.4) < 0.01), 'Lautstärke 40 %');
    await l.page.getByRole('button', { name: 'Schließen' }).click();
    ok('Lautstärke je Person');

    // Leiste in jeder Ansicht: in einen Text-Kanal wechseln, Leiste bleibt
    await liste(l.page).getByRole('link', { name: /allgemein/ }).click();
    await l.page.getByRole('log').waitFor();
    await leiste(l.page).getByText('Verbunden: sprechzimmer').waitFor();
    await leiste(l.page).getByRole('button', { name: 'Mikrofon ausschalten' }).click();
    await n.page.locator('.raumkarte--stumm', { hasText: 'Lena' }).waitFor();
    await leiste(l.page).getByRole('button', { name: 'Mikrofon einschalten' }).click();
    await n.page.waitForTimeout(300);
    assert.equal(await n.page.locator('.raumkarte--stumm', { hasText: 'Lena' }).count(), 0);
    ok('Leiste „Verbunden“ bleibt in anderen Kanälen sichtbar und bedienbar');

    // Verlassen
    await leiste(l.page).getByRole('button', { name: 'Sprachkanal verlassen' }).click();
    await warteBis(async () => (await karten(n.page).count()) === 1, 'Noah sieht nur noch sich');
    await warteBis(async () => (await audios(n.page)) === 0 && (await audios(l.page)) === 0, 'Audio aufgeräumt');
    assert.equal(await leiste(l.page).isHidden(), true);
    const toene = async (page) => page.evaluate(() => globalThis.__kfKlaenge ?? []);
    await warteBis(async () => (await toene(n.page)).includes('geht'), 'Noah hört „geht“');
    const tn = await toene(n.page); const tl = await toene(l.page);
    assert.ok(tn.includes('beitreten') && tn.includes('kommt') && tn.includes('taub') && tn.includes('hoeren'), `Töne bei Noah: ${tn}`);
    assert.ok(tl.includes('beitreten') && tl.includes('stumm') && tl.includes('laut') && tl.includes('verlassen'), `Töne bei Lena: ${tl}`);
    assert.ok(!tl.includes('kommt'), 'Lena hört kein „kommt“ für Noah, der schon da war');
    ok('Töne: Beitreten, Verlassen, jemand kommt/geht, Stumm, Taub');
    await n.ctx.close(); await l.ctx.close();
    ok('Verlassen: Leitungen und Audio aufgeräumt, Leiste weg, die andere Person sieht es sofort');
  }

  // ---------------------------------------------------------------- Mikrofon verweigert, Rechte
  {
    const b = mitSprachkanal(daten(NOAH));
    const { ctx, page, probleme } = await oeffnen(b, { vorStart: ({ page: p }) => p.addInitScript(() => {
      const md = navigator.mediaDevices; const orig = md.getUserMedia.bind(md);
      md.getUserMedia = async (c) => { if (window.__mikFehler) throw new DOMException('Test', window.__mikFehler); return orig(c); };
    }) });
    await page.evaluate(() => { window.__mikFehler = 'NotAllowedError'; });
    await oeffneRaum(page);
    await page.getByRole('button', { name: 'Beitreten' }).click();
    await page.getByRole('alert').filter({ hasText: 'Mikrofon ist blockiert' }).waitFor();
    assert.equal(await leiste(page).isHidden(), true);
    assert.equal(b.aufrufe.track.filter((t) => t.topic.includes(':voice:') && t.art === 'track').length, 0, 'ohne Mikrofon wird nichts als „im Raum“ gemeldet');
    ok('Mikrofon verweigert: verständliche Meldung, nicht im Raum');
    await page.evaluate(() => { window.__mikFehler = null; });
    await page.getByRole('button', { name: 'Beitreten' }).click();
    await leiste(page).waitFor();
    await page.getByRole('button', { name: 'Verlassen', exact: true }).click();
    await leiste(page).waitFor({ state: 'hidden' });
    assert.equal(b.aufrufe.track.filter((t) => t.topic.includes(':voice:') && t.art === 'untrack').length >= 1, true, 'beim Verlassen untrack');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Nach Freigabe klappt es, Verlassen meldet sich ab');

    // Stummgeschaltet (Schritt 4): darf nicht beitreten
    b.profilAendern(NOAH.id, { muted_until: new Date(Date.now() + 3600_000).toISOString() });
    await page.getByRole('button', { name: 'Beitreten' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Beitreten' }).isDisabled(), true);
    await page.getByText('Du bist stummgeschaltet und darfst hier nicht sprechen.').waitFor();
    ok('Stummgeschaltete Person kann nicht beitreten');
    await ctx.close();
  }

  // ---------------------------------------------------------------- Moderation (stumm, raus)
  {
    const bn = mitSprachkanal(daten(NOAH));
    const be = mitSprachkanal(daten(EMANUEL));
    const n = await oeffnen(bn, { breit: true });
    const e = await oeffnen(be, { breit: true });
    await oeffneRaum(n.page); await beitreten(n.page);
    await oeffneRaum(e.page); await beitreten(e.page);
    await verbunden(n.page, 1); await verbunden(e.page, 1);

    // Mitglied hat keine Moderation
    await n.page.locator('.raumkarte', { hasText: 'Emanuel' }).getByRole('button').click();
    assert.equal(await n.page.getByRole('button', { name: /Stummschalten/ }).count(), 0);
    await n.page.getByRole('button', { name: 'Schließen' }).click();

    // Admin schaltet Noah stumm
    await e.page.locator('.raumkarte', { hasText: 'Noah' }).getByRole('button').click();
    await e.page.getByRole('button', { name: /Stummschalten \(10 Min\.\)/ }).click();
    await e.page.locator('.schleier').waitFor({ state: 'detached' });
    await n.page.getByText(/Die Moderation hat dich stummgeschaltet/).waitFor();
    assert.equal(await n.page.getByRole('button', { name: 'Stumm (Moderation)' }).isDisabled(), true);
    assert.equal(await leiste(n.page).getByRole('button', { name: 'Von der Moderation stummgeschaltet' }).isDisabled(), true);
    await e.page.locator('.raumkarte--stumm', { hasText: 'Noah' }).waitFor();
    assert.equal(bn.aufrufe.voiceModeriert, undefined);
    assert.equal(be.aufrufe.voiceModeriert.length, 1);
    ok('Moderation: stummschalten – die Person kann ihr Mikrofon nicht mehr einschalten');

    // Aufheben
    await e.page.locator('.raumkarte', { hasText: 'Noah' }).getByRole('button').click();
    await e.page.getByRole('button', { name: 'Stummschaltung aufheben' }).click();
    await e.page.locator('.schleier').waitFor({ state: 'detached' });
    await n.page.getByRole('button', { name: 'Mikrofon', exact: true }).waitFor();
    assert.equal(await n.page.getByRole('button', { name: 'Mikrofon', exact: true }).isEnabled(), true);
    ok('Moderation: Stummschaltung aufheben');

    // Entfernen
    await e.page.locator('.raumkarte', { hasText: 'Noah' }).getByRole('button').click();
    await e.page.getByRole('button', { name: /Aus dem Raum entfernen/ }).click();
    await n.page.getByText('Die Moderation hat dich aus dem Raum entfernt.').waitFor();
    await leiste(n.page).waitFor({ state: 'hidden' });
    await warteBis(async () => (await karten(e.page).count()) === 1, 'Admin sieht nur noch sich');
    await n.page.getByRole('button', { name: 'Beitreten' }).click();
    await n.page.getByRole('alert').filter({ hasText: 'aus diesem Raum entfernt' }).waitFor();
    assert.equal(await leiste(n.page).isHidden(), true);
    ok('Moderation: aus dem Raum entfernen – Person ist weg und kommt vorerst nicht wieder rein');

    // Datenbank-Regel: auch ein umgebauter Browser darf nicht (track wird verweigert)
    assert.equal(hub.sperren.length, 1);
    await n.ctx.close(); await e.ctx.close();
  }

  // ---------------------------------------------------------------- Verwaltung: Sprachkanal anlegen
  {
    const b = daten(EMANUEL);
    const { ctx, page, probleme } = await oeffnen(b, { breit: true });
    await page.getByRole('button', { name: 'Verwaltung' }).click();
    const v = page.getByRole('dialog');
    await v.getByRole('tab', { name: 'Kanäle' }).click();
    await v.getByRole('button', { name: /Neuer Kanal/ }).click();
    await v.getByLabel('Name', { exact: true }).fill('quatschen');
    await v.getByRole('switch', { name: /Sprachkanal/ }).check();
    await v.getByText('Sprechen und Beitreten ab').waitFor();
    assert.equal(await v.getByRole('switch', { name: /Ankündigungskanal/ }).isVisible(), false);
    await v.getByRole('button', { name: 'Kanal anlegen' }).click();
    await v.getByRole('button', { name: 'Kanal quatschen bearbeiten' }).waitFor();
    const neu = b.kanaele.find((k) => k.name === 'quatschen');
    assert.equal(neu.kind, 'voice');
    assert.equal(neu.is_announcement, false);
    await v.getByText(/Sprachkanal · Sehen/).waitFor();
    await liste(page).getByRole('link', { name: /quatschen/ }).waitFor();
    await v.getByRole('button', { name: 'Kanal quatschen bearbeiten' }).click();
    assert.equal(await v.getByRole('switch', { name: /Sprachkanal/ }).isDisabled(), true, 'Art ist nach dem Anlegen fest');
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok('Verwaltung: Sprachkanal anlegen (kind = voice), Art danach nicht änderbar');
    await ctx.close();
  }


  // ---------------------------------------------------------------- Bildschirm teilen
  {
    hub.sperren.length = 0;
    const schirmStub = () => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const c = document.createElement('canvas'); c.width = 640; c.height = 360;
        const g = c.getContext('2d'); let i = 0;
        setInterval(() => { g.fillStyle = `hsl(${(i += 9) % 360} 70% 50%)`; g.fillRect(0, 0, 640, 360); g.fillStyle = '#fff'; g.fillRect(i % 600, 100, 40, 40); }, 80);
        return c.captureStream(15);
      };
    };
    const mitStub = ({ page }) => page.addInitScript(schirmStub);
    const bn = mitSprachkanal(daten(NOAH)); const bl = mitSprachkanal(daten(LENA)); const be = mitSprachkanal(daten(EMANUEL));
    const n = await oeffnen(bn, { breit: true, vorStart: mitStub });
    const l = await oeffnen(bl, { breit: true, vorStart: mitStub });
    await oeffneRaum(n.page); await beitreten(n.page);
    await oeffneRaum(l.page); await beitreten(l.page);
    await verbunden(n.page, 1); await verbunden(l.page, 1);
    const spielt = (page) => page.evaluate(() => { const v = document.querySelector('.buehne video'); return !!v && v.videoWidth > 0 && !!v.srcObject?.getVideoTracks().length; });

    assert.equal(await l.page.locator('.buehne').isHidden(), true, 'ohne Teilen keine Bühne');
    await n.page.getByRole('button', { name: 'Bildschirm', exact: true }).click();
    await n.page.getByText('Du teilst deinen Bildschirm').waitFor();
    await l.page.getByText('Noah teilt den Bildschirm').waitFor();
    await warteBis(() => spielt(l.page), 'Lena sieht Noahs Bildschirm (Bild kommt an)');
    await l.page.locator('.sprecher__live').waitFor();
    assert.equal(await n.page.getByRole('button', { name: 'Beenden', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await audios(l.page), 1, 'Ton läuft weiter');
    await foto(l.page, 'sprachraum-bildschirm');
    ok('Bildschirm teilen: Bild kommt per WebRTC an, Ton läuft weiter');

    // nur eine Person gleichzeitig
    await l.page.getByRole('button', { name: 'Bildschirm', exact: true }).click();
    await l.page.getByRole('alert').filter({ hasText: 'Noah teilt gerade den Bildschirm' }).waitFor();
    ok('Es teilt immer nur eine Person');

    // wer später dazukommt, sieht das Bild auch
    const e = await oeffnen(be, { breit: true, vorStart: mitStub });
    await oeffneRaum(e.page); await beitreten(e.page);
    await e.page.getByText('Noah teilt den Bildschirm').waitFor();
    await warteBis(() => spielt(e.page), 'Emanuel (später beigetreten) sieht den Bildschirm');
    ok('Wer später beitritt, sieht den geteilten Bildschirm sofort');

    // beenden (auch über „Freigabe beenden“ des Browsers)
    await n.page.getByRole('button', { name: 'Beenden', exact: true }).click();
    await l.page.locator('.buehne').waitFor({ state: 'hidden' });
    await e.page.locator('.buehne').waitFor({ state: 'hidden' });
    await warteBis(async () => (await l.page.locator('.sprecher__live').count()) === 0, 'Symbol weg');
    await l.page.getByRole('button', { name: 'Bildschirm', exact: true }).click();
    await l.page.getByText('Du teilst deinen Bildschirm').waitFor();
    await warteBis(() => spielt(n.page), 'Jetzt sieht Noah Lenas Bildschirm');
    await l.page.evaluate(() => document.querySelector('.buehne video').srcObject.getVideoTracks()[0].stop()); // wie „Freigabe beenden“ der Leiste im Browser (ended-Ereignis feuert hier nicht von selbst)
    await l.page.getByRole('button', { name: 'Beenden', exact: true }).click();
    await n.page.locator('.buehne').waitFor({ state: 'hidden' });
    await warteBis(async () => (await audios(n.page)) === 2 && (await audios(l.page)) === 2, 'Ton läuft bei drei Personen');
    ok('Teilen beenden, Wechsel zu einer anderen Person, Ton bleibt');
    await n.ctx.close(); await l.ctx.close(); await e.ctx.close();
  }

  // ---------------------------------------------------------------- Geister: wer nicht mehr da ist, verschwindet
  {
    hub.sperren.length = 0;
    const b = mitSprachkanal(daten(NOAH));
    const { ctx, page } = await oeffnen(b, { breit: true, vorStart: ({ page: p }) => p.addInitScript(() => { window.__kfStaleMs = 2000; }) });
    const topic = `realtime:voice:${SPRECH}`;
    const sprecher = (name) => page.locator('.kanal__sprecher .sprecher', { hasText: name });
    // ein Eintrag von mir selbst, obwohl ich gar nicht im Raum bin (z. B. alte Sitzung): wird nicht angezeigt
    hub.geist(topic, NOAH.id, { m: false, t: false });
    hub.geist(topic, LENA.id, { m: false, t: false });
    await sprecher('Lena').waitFor();
    assert.equal(await sprecher('Noah').count(), 0, 'ich stehe nicht in der Liste, wenn ich nicht beigetreten bin');
    await sprecher('Lena').waitFor({ state: 'detached', timeout: 8000 });
    ok('Geister: Eintrag ohne Lebenszeichen verschwindet; eigener Eintrag zählt nur, wenn ich wirklich drin bin');

    // mein eigener Beitritt: Lebenszeichen halten mich in der Liste, Verlassen nimmt mich sofort heraus
    await oeffneRaum(page); await beitreten(page);
    await sprecher('Noah').waitFor();
    await page.waitForTimeout(3500); // länger als die Frist
    assert.equal(await sprecher('Noah').count(), 1, 'durch Lebenszeichen bleibe ich drin');
    await page.getByRole('button', { name: 'Verlassen', exact: true }).first().click();
    await sprecher('Noah').waitFor({ state: 'detached', timeout: 1500 });
    assert.equal(await page.locator('.sprachraum__karten .raumkarte').count(), 0);
    ok('Nach dem Verlassen stehe ich sofort nicht mehr in der Liste');
    await ctx.close();
  }

  // ---------------------------------------------------------------- Nie „null“, „false“ oder „0“ als Text
  {
    const b = mitSprachkanal(daten(NOAH));
    const { ctx, page } = await oeffnen(b, { breit: true });
    await liste(page).getByRole('link', { name: /hausaufgaben/ }).click(); // Kanal ohne Beschreibung
    await page.getByRole('heading', { name: 'hausaufgaben' }).waitFor();
    const kopf = await page.locator('.chat-kopf__text').innerText();
    assert.equal(kopf.trim(), 'hausaufgaben');
    await oeffneRaum(page); // Sprachkanal mit Beschreibung, aber niemand da
    await page.getByRole('button', { name: 'Beitreten' }).waitFor();
    const text = await page.locator('.sprachraum__inhalt').innerText();
    assert.ok(!/\b(null|undefined|false|true|NaN)\b/.test(text), `Ungewollter Text: ${text}`);
    await liste(page).getByRole('link', { name: /allgemein/ }).click();
    await page.getByRole('button', { name: 'Profil von Lena' }).first().click(); // Person ohne Badges
    await page.locator('.blatt .profil__kopf').waitFor();
    const profil = await page.locator('.blatt').innerText();
    assert.ok(!/\b(null|undefined|false|true|NaN)\b/.test(profil), `Ungewollter Text im Profil: ${profil}`);
    assert.ok(profil.includes('Noch keine Bio'), 'Profil ohne Bio sagt das');
    ok('Kanal ohne Beschreibung und leerer Raum: kein „null“/„false“ als Text');
    await ctx.close();
  }

  // ---------------------------------------------------------------- Handy und Dunkelmodus (Bildschirmfotos)
  {
    hub.sperren.length = 0; // Sperre aus dem Moderations-Szenario weg
    const bn = mitSprachkanal(daten(NOAH));
    const bl = mitSprachkanal(daten(LENA));
    const n = await oeffnen(bn, { dunkel: true });
    const l = await oeffnen(bl, { breit: true });
    await oeffneRaum(l.page); await beitreten(l.page);
    await foto(n.page, 'sprachraum-handy-liste');
    await n.page.locator('.kanal__sprecher .sprecher', { hasText: 'Lena' }).waitFor();
    await n.page.getByRole('link', { name: /sprechzimmer/ }).click();
    await beitreten(n.page);
    await verbunden(n.page, 1);
    await foto(n.page, 'sprachraum-handy-dunkel');
    await n.page.getByRole('link', { name: 'Zurück zu den Kanälen' }).click();
    await leiste(n.page).waitFor();
    await foto(n.page, 'sprachraum-handy-liste-verbunden');
    ok('Handy/dunkel: Leiste über der Kanalliste, Teilnehmer unter dem Kanal');
    await n.ctx.close(); await l.ctx.close();
  }
  console.log('\nALLE SPRACHRAUM-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 20).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
