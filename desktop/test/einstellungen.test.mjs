import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bereinigen, oeffnen } from '../src/einstellungen.js';

test('Standardwerte und Begrenzung', () => {
  const s = bereinigen({ spielErkennung: 'ja', fenster: { breite: 5, hoehe: 'x', x: 10, y: 20 }, zoom: 99, eigeneSpiele: { 'A.EXE': 'Spiel', b: 3 }, ignorierteProgramme: ['X.exe', 5] });
  assert.equal(s.spielErkennung, true);
  assert.equal(s.mitWindowsStarten, false);
  assert.deepEqual(s.fenster, { breite: 800, hoehe: 820, maximiert: false, x: 10, y: 20 });
  assert.equal(s.zoom, 5);
  assert.deepEqual(s.eigeneSpiele, { 'a.exe': 'Spiel' });
  assert.deepEqual(s.ignorierteProgramme, ['x.exe']);
});

test('ignorierte Spiele: Doppelte und Leeres fliegen raus', () => {
  assert.deepEqual(bereinigen({ ignorierteSpiele: ['A', 'A', ' ', 5, ' B '] }).ignorierteSpiele, ['A', 'B']);
});

test('speichern und wieder lesen; kaputte Datei → Standard', () => {
  const ordner = mkdtempSync(join(tmpdir(), 'kt-'));
  const a = oeffnen(ordner);
  assert.equal(a.daten.imTrayBleiben, true);
  a.setzen({ imTrayBleiben: false, mitWindowsStarten: true });
  a.sofortSpeichern();
  assert.equal(JSON.parse(readFileSync(a.datei, 'utf8')).imTrayBleiben, false);
  assert.equal(oeffnen(ordner).daten.mitWindowsStarten, true);
  writeFileSync(join(ordner, 'einstellungen.json'), '{kaputt');
  assert.equal(oeffnen(ordner).daten.imTrayBleiben, true);
});
