// Ende-zu-Ende-Test: Einstellungen als eigener Screen (Zahnrad neben „Mein Konto“), getrennt vom Konto-Blatt.
// Start: node tests/e2e/einstellungen.mjs   (Bildschirmfotos nach $KF_SHOTS, wenn gesetzt)
// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { csp, daten, foto, ok, oeffnen, beenden } from './umgebung.mjs';

let fehler = 0;
try {
  for (const [name, opt] of [['mobil', {}], ['breit', { breit: true }], ['dunkel', { breit: true, dunkel: true }]]) {
    const { ctx, page, probleme } = await oeffnen(daten(), opt);
    // Konto-Blatt: Profil, Status, Namensschild – aber keine Einstellungen mehr
    await page.getByRole('button', { name: 'Mein Konto' }).click();
    const konto = page.getByRole('dialog');
    await konto.getByRole('radiogroup', { name: 'Mein Status' }).waitFor();
    for (const weg of ['Modus', 'Standardreaktion']) assert.equal(await konto.getByRole('radiogroup', { name: weg }).count(), 0, `${weg} nicht mehr im Konto`);
    assert.equal(await konto.getByRole('switch', { name: /Lesebestätigung teilen|Spiel anzeigen/ }).count(), 0, 'Schalter nicht mehr im Konto');
    assert.equal(await konto.getByRole('button', { name: /Abmelden|Konto löschen/ }).count(), 0, 'Abmelden/Löschen nicht mehr im Konto');
    await page.keyboard.press('Escape');
    await konto.waitFor({ state: 'detached' });

    // Einstellungen: eigener Screen mit Zahnrad
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const einst = page.getByRole('dialog', { name: 'Einstellungen' });
    await einst.getByRole('radiogroup', { name: 'Modus' }).waitFor();
    await einst.getByRole('radiogroup', { name: 'Standardreaktion' }).waitFor();
    await einst.getByRole('switch', { name: /Lesebestätigung teilen/ }).waitFor();
    await einst.getByRole('switch', { name: /Spiel anzeigen/ }).waitFor();
    await einst.getByRole('button', { name: /Meine Daten herunterladen/ }).waitFor();
    await einst.getByRole('button', { name: 'Abmelden' }).waitFor();
    await einst.getByRole('button', { name: /Konto löschen/ }).waitFor();
    assert.equal(await einst.getByRole('radiogroup', { name: 'Mein Status' }).count(), 0, 'Status bleibt im Konto');
    await page.waitForTimeout(400);
    await foto(page, `einstellungen-${name}`);
    // zweimal öffnen geht nicht doppelt; Esc schließt
    await page.keyboard.press('Escape');
    await einst.waitFor({ state: 'detached' });
    // Knopf „Schließen“ geht auch
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    await page.getByRole('button', { name: 'Einstellungen schließen' }).click();
    await einst.waitFor({ state: 'detached' });
    // Konto löschen öffnet den Dialog und schließt die Einstellungen
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    await page.getByRole('button', { name: /Konto löschen/ }).click();
    await page.getByRole('button', { name: 'Konto endgültig löschen' }).waitFor();
    await einst.waitFor({ state: 'detached' });
    assert.deepEqual(csp(probleme), [], 'CSP-Verstöße');
    ok(`Einstellungen (${name}): eigener Screen, Konto-Blatt ohne Einstellungen`);
    await ctx.close();
  }
  console.log('\nALLE EINSTELLUNGEN-TESTS BESTANDEN');
} catch (e) {
  fehler++;
  console.error('\nFEHLER:', e.stack?.split('\n').slice(0, 8).join('\n') ?? e.message);
} finally {
  await beenden(fehler);
}
