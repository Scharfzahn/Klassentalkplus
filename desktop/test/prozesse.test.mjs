import test from 'node:test';
import assert from 'node:assert/strict';
import { csvZeile, tasklistLesen, psLesen } from '../src/prozesse.js';

test('tasklist-CSV wird gelesen', () => {
  const text = '"System Idle Process","0","Services","0","8 K"\r\n"chrome.exe","1234","Console","1","120.000 K"\r\n"Bob ""B"".exe","77","Console","1","1 K"\r\n\r\n';
  assert.deepEqual(tasklistLesen(text), [
    { name: 'System Idle Process', pid: 0 }, { name: 'chrome.exe', pid: 1234 }, { name: 'Bob "B".exe', pid: 77 },
  ]);
  assert.deepEqual(csvZeile('"a","b,c"'), ['a', 'b,c']);
});

test('ps-Ausgabe: Pfad mit Leerzeichen bleibt ganz', () => {
  const l = psLesen('  12 /usr/bin/bash --login\n 345 /home/u/.steam/steam/steamapps/common/Portal 2/portal2_linux -game portal2\nkaputt\n');
  assert.equal(l.length, 2);
  assert.equal(l[1].pfad, '/home/u/.steam/steam/steamapps/common/Portal 2/portal2_linux');
  assert.equal(l[1].name, 'portal2_linux');
  assert.equal(l[0].pid, 12);
});
