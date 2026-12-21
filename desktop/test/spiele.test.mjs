import test from 'node:test';
import assert from 'node:assert/strict';
import { erkenneAlle, wachter, ordnerName, eigenesSpielAusDatei } from '../src/spiele.js';

const p = (name, pfad, befehl) => ({ name, pfad, befehl });

test('bekannte Spiele werden am Programmnamen erkannt (Groß/Klein egal)', () => {
  assert.deepEqual(erkenneAlle([p('chrome.exe'), p('CS2.exe'), p('Discord.exe')]), ['Counter-Strike 2']);
  assert.deepEqual(erkenneAlle([p('VALORANT-Win64-Shipping.exe')]), ['VALORANT']);
});

test('Steam/Epic/Riot/Xbox: Ordnername wird zum Spielnamen', () => {
  assert.deepEqual(erkenneAlle([p('Hades.exe', 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Hades\\x64\\Hades.exe')]), ['Hades']);
  assert.deepEqual(erkenneAlle([p('Celeste.exe', 'D:\\Spiele\\SteamLibrary\\steamapps\\common\\Celeste\\Celeste.exe')]), ['Celeste']);
  assert.deepEqual(erkenneAlle([p('x.exe', 'C:\\Program Files\\Epic Games\\Fortnite\\FortniteGame\\x.exe')]), ['Fortnite']);
  assert.deepEqual(erkenneAlle([p('Forza.exe', 'C:\\XboxGames\\Forza Horizon 5\\Content\\Forza.exe')]), ['Forza Horizon 5']);
  assert.deepEqual(erkenneAlle([p('game.x86_64', '/home/u/.steam/steam/steamapps/common/Portal 2/game.x86_64')]), ['Portal 2']);
});

test('Hilfsprogramme, Launcher und Steam-Werkzeuge zählen nicht', () => {
  assert.deepEqual(erkenneAlle([
    p('UnityCrashHandler64.exe', 'C:\\Steam\\steamapps\\common\\Hades\\UnityCrashHandler64.exe'),
    p('EasyAntiCheat.exe', 'C:\\Steam\\steamapps\\common\\Foo\\EasyAntiCheat.exe'),
    p('x.exe', 'C:\\Steam\\steamapps\\common\\Steamworks Shared\\x.exe'),
    p('EpicGamesLauncher.exe', 'C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe'),
    p('RiotClientServices.exe', 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe'),
    p('steam.exe', 'C:\\Program Files (x86)\\Steam\\steam.exe'),
  ]), []);
});

test('Minecraft Java nur mit passender Befehlszeile', () => {
  assert.deepEqual(erkenneAlle([p('javaw.exe', 'C:\\java\\javaw.exe', 'javaw -Xmx2G net.minecraft.client.main.Main')]), ['Minecraft']);
  assert.deepEqual(erkenneAlle([p('javaw.exe', 'C:\\java\\javaw.exe', 'javaw -jar bank.jar')]), []);
});

test('eigene Spiele gewinnen, ignorierte Programme werden übersprungen', () => {
  assert.deepEqual(erkenneAlle([p('mein.exe'), p('cs2.exe')], { eigene: { 'MEIN.exe': 'Mein  Spiel' }, ignoriert: ['cs2.exe'] }), ['Mein Spiel']);
});

test('ignorierte Spiele (nach Namen) fallen weg, das nächste läuft weiter', () => {
  const l = [p('cs2.exe'), p('Hades.exe', 'C:\\Steam\\steamapps\\common\\Hades\\Hades.exe')];
  assert.deepEqual(erkenneAlle(l, { ignorierteSpiele: ['counter-strike 2'] }), ['Hades']);
  assert.deepEqual(erkenneAlle(l, { ignorierteSpiele: ['Counter-Strike 2', 'HADES'] }), []);
  const w = wachter();
  assert.deepEqual(w.schritt(['Counter-Strike 2']), { name: 'Counter-Strike 2' });
  assert.deepEqual(w.zuruecksetzen(), { name: null });
  assert.deepEqual(w.schritt(['Hades']), { name: 'Hades' });
});

test('Namen werden bereinigt', () => {
  assert.equal(ordnerName('Foo_Bar\u0007  Baz'), 'Foo Bar Baz');
  assert.equal(ordnerName('x'.repeat(100)).length, 64);
});

test('Wächter: neues Spiel sofort, Ende erst nach zwei Durchgängen ohne Treffer', () => {
  const w = wachter();
  assert.equal(w.schritt([]), null);
  assert.deepEqual(w.schritt(['A']), { name: 'A' });
  assert.equal(w.schritt(['A']), null);
  assert.equal(w.schritt([]), null);             // 1. Lücke: noch nichts
  assert.equal(w.schritt(['A']), null);          // wieder da: kein Flackern
  assert.equal(w.schritt([]), null);
  assert.deepEqual(w.schritt([]), { name: null }); // 2. Lücke: Ende
  assert.deepEqual(w.schritt(['B', 'A']), { name: 'B' });
  assert.equal(w.schritt(['A', 'B']), null);     // B läuft weiter → bleibt
  assert.deepEqual(w.schritt(['A']), { name: 'A' }); // B weg, A läuft → sofort A
  assert.deepEqual(w.zuruecksetzen(), { name: null });
  assert.equal(w.zuruecksetzen(), null);
});

test('eigenes Spiel aus der Dateiauswahl', () => {
  assert.deepEqual(eigenesSpielAusDatei('D:\\Spiele\\Mein_Spiel-2.exe'), { programm: 'mein_spiel-2.exe', name: 'Mein Spiel 2' });
  assert.deepEqual(eigenesSpielAusDatei('/opt/games/Foo.x86_64'), { programm: 'foo.x86_64', name: 'Foo' });
  assert.equal(eigenesSpielAusDatei(''), null);
  const { programm, name } = eigenesSpielAusDatei('C:\\x\\Mein_Spiel.exe');
  assert.deepEqual(erkenneAlle([{ name: 'Mein_Spiel.exe' }], { eigene: { [programm]: name } }), ['Mein Spiel']);
});
