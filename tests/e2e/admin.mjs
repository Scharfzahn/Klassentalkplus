// Ende-zu-Ende-Test der Verwaltung: wer sie sieht, Rollen, Stummschalten, Kanäle anlegen/ändern/
// sortieren/löschen, Echtzeit. Supabase wird nachgebaut, getestet wird die App selbst.
// Start: node tests/e2e/admin.mjs   (Bildschirmfotos landen in $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { EMANUEL, LENA, NOAH, beenden, csp, daten, foto, ok, oeffnen, verlauf } from './umgebung.mjs';

let fehler = 0;
const verw = (page) => page.locator('.blatt--hoch');
const knopf = (page) => page.getByRole('button', { name: 'Verwaltung' });
const letzterDialog = (page) => page.locator('.schleier[role="dialog"]').last();
const bis = (iso) => Math.abs(new Date(iso).getTime() - Date.now());

try {
  // 1) Mitglied sieht keine Verwaltung
  {
    const b = daten(NOAH);
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('navigation', { name: 'Kanäle' }).getByText('allgemein').waitFor();
    assert.equal(await knopf(page).isVisible(), false);
    ok('Mitglied: kein Verwaltungs-Knopf');
    await ctx.close();
  }

  // 2) Admin: Personenliste, Rollen, Stummschalten
  {
    const b = daten(EMANUEL);
    const { ctx, page, probleme } = await oeffnen(b);
    await knopf(page).click();
    const v = verw(page);
    await v.getByRole('tab', { name: 'Personen' }).waitFor();
    await v.getByRole('tab', { name: 'Kanäle' }).waitFor();
    assert.equal(await v.getByRole('tab', { name: 'Personen' }).getAttribute('aria-selected'), 'true');
    const zeilen = v.locator('.verw-zeile');
    assert.equal(await zeilen.count(), 3);
    assert.match(await zeilen.first().innerText(), /Emanuel \(du\)/, 'Admin steht oben, eigene Zeile markiert');
    // Admins öffnen sich selbst (Aura einstellen), Rolle ändern gibt es dort nicht
    await v.getByRole('button', { name: /Emanuel, Admin, das bist du, öffnen/ }).click();
    await v.getByRole('spinbutton', { name: 'Aura von Emanuel' }).waitFor();
    assert.equal(await v.getByRole('radiogroup', { name: 'Rolle von Emanuel' }).count(), 0, 'eigene Rolle nicht änderbar');
    await v.getByRole('button', { name: /Personen/ }).first().click();
    await v.getByRole('button', { name: /Lena, Mitglied/ }).waitFor();
    await foto(page, 'admin-personen');
    ok('Admin: Personenliste (3), sich selbst öffnen nur für Aura (ohne Rolle)');

    // Lena → Moderator (direkt)
    await v.getByRole('button', { name: /Lena, Mitglied/ }).click();
    await v.getByRole('radiogroup', { name: 'Rolle von Lena' }).waitFor();
    await foto(page, 'admin-person');
    await v.getByRole('radio', { name: 'Moderator' }).click();
    await v.locator('.segment__knopf[aria-checked="true"]', { hasText: 'Moderator' }).waitFor();
    assert.deepEqual(b.aufrufe.rollen.at(-1), { target: '00000000-0000-0000-0000-000000000003', new_role: 'moderator' });
    ok('Rolle: Lena wird Moderator');

    // Lena → Admin: erst Rückfrage; Abbrechen ändert nichts
    await v.getByRole('radio', { name: 'Admin' }).click();
    await letzterDialog(page).getByText('Lena zum Admin machen?').waitFor();
    await letzterDialog(page).getByRole('button', { name: 'Abbrechen' }).click();
    await page.waitForTimeout(400);
    assert.equal(b.aufrufe.rollen.length, 1, 'Abbrechen = kein Aufruf');
    await v.getByRole('radio', { name: 'Admin' }).click();
    await letzterDialog(page).getByRole('button', { name: 'Zum Admin machen' }).click();
    await v.locator('.segment__knopf[aria-checked="true"]', { hasText: 'Admin' }).waitFor();
    assert.equal(b.aufrufe.rollen.at(-1).new_role, 'admin');
    ok('Zum Admin machen: Rückfrage, Abbrechen wirkungslos, Bestätigen setzt Rolle');

    // Stummschalten (Lena ist jetzt Admin → keine Aktion; zurück auf Mitglied)
    assert.equal(await v.getByRole('button', { name: /Stumm|Stunde/ }).count(), 0, 'Admins lassen sich nicht stummschalten');
    await v.getByRole('radio', { name: 'Mitglied' }).click();
    await v.locator('.segment__knopf[aria-checked="true"]', { hasText: 'Mitglied' }).waitFor();
    await v.getByRole('button', { name: '1 Stunde' }).click();
    await v.getByText(/Lena ist stummgeschaltet bis/).waitFor();
    assert.ok(Math.abs(bis(b.aufrufe.stumm.at(-1).until) - 3600_000) < 10_000, 'Dauer ≈ 1 Stunde');
    await v.getByRole('button', { name: 'Stummschaltung aufheben' }).click();
    await v.getByText(/Lena ist stummgeschaltet bis/).waitFor({ state: 'detached' });
    assert.equal(b.aufrufe.stumm.at(-1).until, null);
    ok('Stummschalten: 1 Stunde, anzeigen, aufheben');

    // zurück zur Liste: Rolle erscheint
    await v.getByRole('button', { name: /Personen/ }).click();
    await v.getByRole('button', { name: /Lena, Mitglied/ }).waitFor();
    assert.deepEqual(csp(probleme), []);
    await ctx.close();
  }

  // 3) Admin: Kanäle
  {
    const b = daten(EMANUEL);
    const { ctx, page, probleme } = await oeffnen(b);
    const liste = page.getByRole('navigation', { name: 'Kanäle' });
    await knopf(page).click();
    const v = verw(page);
    await v.getByRole('tab', { name: 'Kanäle' }).click();
    await v.getByRole('button', { name: 'Kanal allgemein bearbeiten' }).waitFor();
    await foto(page, 'admin-kanaele');

    // anlegen: Name wird bereinigt
    await v.getByRole('button', { name: /Neuer Kanal/ }).click();
    await v.getByLabel('Name', { exact: true }).fill('Mathe Hausaufgaben!');
    await v.getByRole('button', { name: 'Kanal anlegen' }).click();
    await v.getByRole('button', { name: 'Kanal Mathe-Hausaufgaben bearbeiten' }).waitFor();
    const neu = b.kanaele.find((k) => k.name === 'Mathe-Hausaufgaben');
    assert.ok(neu, 'angelegt');
    assert.equal(neu.position, 4);
    await liste.locator('.kanal__name', { hasText: 'Mathe-Hausaufgaben' }).waitFor();
    ok('Kanal anlegen: Name bereinigt, ans Ende, erscheint live in der Kanalliste');

    // doppelter Name, leerer Name
    await v.getByRole('button', { name: /Neuer Kanal/ }).click();
    await v.getByLabel('Name', { exact: true }).fill('Allgemein');
    await v.getByRole('button', { name: 'Kanal anlegen' }).click();
    await v.getByRole('alert').filter({ hasText: 'gibt es schon' }).waitFor();
    await v.getByLabel('Name', { exact: true }).fill('!!!');
    await v.getByRole('button', { name: 'Kanal anlegen' }).click();
    await v.getByRole('alert').filter({ hasText: 'Bitte gib einen Namen an' }).waitFor();
    assert.equal(b.kanaele.filter((k) => k.name === 'allgemein').length, 1);
    await v.getByRole('button', { name: /Kanäle/ }).click();
    ok('Doppelter und leerer Name werden abgewiesen');

    // bearbeiten: Ankündigung + Rollen
    await v.getByRole('button', { name: 'Kanal hausaufgaben bearbeiten' }).click();
    await v.getByLabel('Thema (optional)').fill('Mathe, Deutsch');
    await v.getByRole('switch', { name: /Ankündigungskanal/ }).check();
    assert.equal(await v.getByLabel('Schreiben darf ab').inputValue(), 'admin', 'Ankündigung → schreiben nur Admins');
    await v.getByLabel('Sehen darf ab').selectOption('moderator');
    assert.deepEqual(await v.getByLabel('Schreiben darf ab').locator('option').allInnerTexts(), ['Moderator', 'Admin'], 'Schreiben nie weiter offen als Sehen');
    await foto(page, 'admin-kanal-formular');
    await v.getByRole('button', { name: 'Speichern' }).click();
    await v.getByRole('button', { name: 'Kanal hausaufgaben bearbeiten' }).waitFor();
    const ha = b.kanaele.find((k) => k.name === 'hausaufgaben');
    assert.deepEqual([ha.topic, ha.is_announcement, ha.min_read_role, ha.min_write_role], ['Mathe, Deutsch', true, 'moderator', 'admin']);
    ok('Kanal bearbeiten: Thema, Ankündigung, Rollen gespeichert');

    // sortieren
    await v.getByRole('button', { name: 'hausaufgaben nach oben', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.verw-zeile--kanal strong')[1]?.textContent === 'hausaufgaben');
    const reihenfolge = [...b.kanaele].sort((x, y) => x.position - y.position).map((k) => k.name);
    assert.deepEqual(reihenfolge, ['ankündigungen', 'hausaufgaben', 'allgemein', 'Mathe-Hausaufgaben']);
    assert.equal(await v.getByRole('button', { name: 'ankündigungen nach oben', exact: true }).isDisabled(), true);
    ok('Kanal verschieben: Reihenfolge und Positionen stimmen');

    // löschen (mit Rückfrage)
    await v.getByRole('button', { name: 'Kanal Mathe-Hausaufgaben bearbeiten' }).click();
    await v.getByRole('button', { name: /Kanal löschen/ }).click();
    await letzterDialog(page).getByText(/Alle Nachrichten in diesem Kanal/).waitFor();
    await letzterDialog(page).getByRole('button', { name: 'Abbrechen' }).click();
    await page.waitForTimeout(400);
    assert.ok(b.kanaele.some((k) => k.name === 'Mathe-Hausaufgaben'), 'Abbrechen löscht nichts');
    await v.getByRole('button', { name: /Kanal löschen/ }).click();
    await letzterDialog(page).getByRole('button', { name: 'Kanal löschen' }).click();
    await v.getByRole('button', { name: 'Kanal Mathe-Hausaufgaben bearbeiten' }).waitFor({ state: 'detached' });
    assert.equal(b.kanaele.some((k) => k.name === 'Mathe-Hausaufgaben'), false);
    await liste.locator('.kanal__name', { hasText: 'Mathe-Hausaufgaben' }).waitFor({ state: 'detached' });
    ok('Kanal löschen: Rückfrage, Abbrechen wirkungslos, danach weg (auch in der Liste)');
    assert.deepEqual(csp(probleme), []);
    await ctx.close();
  }

  // 4) Breit: offenen Kanal löschen → die App springt auf einen anderen
  {
    const b = daten(EMANUEL);
    const { ctx, page } = await oeffnen(b, { breit: true });
    await verlauf(page).locator('.blase__text', { hasText: 'Wer kommt heute zum Lernen?' }).waitFor();
    await knopf(page).click();
    const v = verw(page);
    await v.getByRole('tab', { name: 'Kanäle' }).click();
    await v.getByRole('button', { name: 'Kanal allgemein bearbeiten' }).click();
    await v.getByRole('button', { name: /Kanal löschen/ }).click();
    await letzterDialog(page).getByRole('button', { name: 'Kanal löschen' }).click();
    await page.getByText('Dieser Kanal ist nicht mehr verfügbar.').waitFor();
    await page.waitForFunction(() => /#\/k\/ank/.test(location.hash));
    await v.getByRole('button', { name: 'Fertig' }).click();
    await page.getByRole('log').getByText('Willkommen bei KlassenTalk+!').waitFor();
    ok('Offener Kanal gelöscht: Hinweis, die App wechselt auf einen vorhandenen Kanal');
    await ctx.close();
  }

  // 5) Moderator: nur Stummschalten
  {
    const b = daten(NOAH);
    b.ich.role = 'moderator';
    const { ctx, page } = await oeffnen(b);
    await knopf(page).click();
    const v = verw(page);
    await v.getByRole('button', { name: /Lena, Mitglied/ }).waitFor();
    assert.equal(await v.getByRole('tab').first().isVisible(), false, 'Moderation hat keinen Kanäle-Reiter');
    await v.getByRole('button', { name: /Emanuel, Admin/ }).click();
    await v.getByText('keine Aktionen').waitFor();
    await v.getByRole('button', { name: /Personen/ }).click();
    await v.getByRole('button', { name: /Lena, Mitglied/ }).click();
    assert.equal(await v.getByRole('radiogroup').count(), 0, 'keine Rollenwahl');
    await v.getByRole('button', { name: '10 Minuten' }).click();
    await v.getByText(/Lena ist stummgeschaltet bis/).waitFor();
    assert.ok(Math.abs(bis(b.aufrufe.stumm.at(-1).until) - 600_000) < 10_000);
    await foto(page, 'admin-moderation');
    ok('Moderator: sieht nur Personen, darf Mitglieder stummschalten, keine Rollen, keine Admins');
    await ctx.close();
  }

  // 6) Echtzeit: Rolle ändert sich → Knopf erscheint/verschwindet; Panel schließt sich
  {
    const b = daten(NOAH);
    const { ctx, page } = await oeffnen(b);
    await page.getByRole('navigation', { name: 'Kanäle' }).getByText('allgemein').waitFor();
    await page.waitForTimeout(800);
    assert.equal(await knopf(page).isVisible(), false);
    b.ich.role = 'moderator';
    b.push('profiles', 'UPDATE', b.ich);
    await knopf(page).waitFor({ timeout: 5000 });
    await knopf(page).click();
    await verw(page).waitFor();
    b.ich.role = 'member';
    b.push('profiles', 'UPDATE', b.ich);
    await verw(page).waitFor({ state: 'detached', timeout: 5000 });
    await knopf(page).waitFor({ state: 'hidden' });
    ok('Echtzeit: Rolle gewährt/entzogen → Knopf erscheint/verschwindet, offene Verwaltung schließt sich');
    await ctx.close();
  }

  // 7) Dunkelmodus
  {
    const b = daten(EMANUEL);
    const { ctx, page } = await oeffnen(b, { dunkel: true });
    await knopf(page).click();
    await verw(page).getByRole('button', { name: /Lena, Mitglied/ }).waitFor();
    await foto(page, 'admin-dunkel');
    ok('Dunkelmodus');
    await ctx.close();
  }
  // Aura einstellen (Admin, Migration 0024)
  {
    const b = daten(EMANUEL);
    b.aura = [{ giver_id: NOAH.id, receiver_id: LENA.id, message_id: 'm-1' }];
    const { ctx, page } = await oeffnen(b);
    await knopf(page).click();
    const v = verw(page);
    await v.getByRole('button', { name: /Lena, Mitglied/ }).click();
    const feld = v.getByLabel('Aura von Lena');
    assert.equal(await feld.inputValue(), '1');
    await feld.fill('-3');
    await v.getByRole('button', { name: 'Speichern' }).click();
    await page.locator('.toast', { hasText: 'ganze Zahl' }).waitFor();
    await feld.fill('42');
    await v.getByRole('button', { name: 'Speichern' }).click();
    await page.locator('.toast', { hasText: 'Lena hat jetzt 42 Aura' }).waitFor();
    assert.deepEqual(b.aufrufe.auraSetzen, [{ ziel: LENA.id, wert: 42 }]);
    assert.equal(b.auraKorrektur[LENA.id], 41, 'Korrektur = Wert − Geschenke');
    await page.getByRole('button', { name: 'Fertig' }).click();
    ok('Admin: Aura einer Person einstellen (Fehler bei negativ, Summe gespeichert)');
    await ctx.close();
  }
  // Mitglieder/Moderation sehen kein Aura-Feld
  {
    const b = daten(EMANUEL);
    b.leute.find((p) => p.id === EMANUEL.id).role = 'moderator';
    const { ctx, page } = await oeffnen(b);
    await knopf(page).click();
    await verw(page).getByRole('button', { name: /Lena, Mitglied/ }).click();
    await verw(page).getByRole('heading', { name: 'Stummschalten' }).waitFor();
    assert.equal(await verw(page).getByLabel('Aura von Lena').count(), 0);
    ok('Moderation: kein Aura-Feld');
    await ctx.close();
  }
  console.log('\nALLE ADMIN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
