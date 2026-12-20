// Erzeugt alle Bilder der Desktop-App und des Installers aus app/img/icon.svg (einmalig; das Ergebnis liegt im Repo).
//   build/icon.ico                       Programm- und Installer-Symbol (16–256 px)
//   build/installerSidebar.bmp           Seitenleiste „Willkommen/Fertig“ (164 × 314)
//   build/uninstallerSidebar.bmp         dito für die Deinstallation
//   build/installerHeader.bmp            Kopfbild der Seiten „Ordner wählen“, „Installieren“ (150 × 57)
//   src/bilder/icon-256.png, tray.png, tray.ico   Fenster- und Infobereich-Symbol
// Start: node scripts/installer-bilder.mjs   (braucht Playwright)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const wurzel = fileURLToPath(new URL('../', import.meta.url));
const svg = readFileSync(`${wurzel}../app/img/icon.svg`, 'utf8');
mkdirSync(`${wurzel}build`, { recursive: true });
mkdirSync(`${wurzel}src/bilder`, { recursive: true });

const browser = await chromium.launch();
const seite = await browser.newPage({ deviceScaleFactor: 1 });

/** HTML rendern → { png, rgba, b, h } */
async function rendern(html, b, h, transparent = false) {
  await seite.setViewportSize({ width: b, height: h });
  await seite.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0;width:${b}px;height:${h}px;overflow:hidden;${transparent ? 'background:transparent' : ''}">${html}</body>`);
  const png = await seite.screenshot({ omitBackground: transparent, clip: { x: 0, y: 0, width: b, height: h } });
  const rgba = await seite.evaluate(async (b64) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(bm.width, bm.height);
    const x = c.getContext('2d');
    x.drawImage(bm, 0, 0);
    return Array.from(x.getImageData(0, 0, bm.width, bm.height).data);
  }, png.toString('base64'));
  return { png, rgba: Uint8Array.from(rgba), b, h };
}

// ---- BMP (24 Bit, von unten nach oben) – das Format, das NSIS für Installer-Bilder verlangt
function bmp({ rgba, b, h }) {
  const zeile = Math.ceil((b * 3) / 4) * 4;
  const daten = Buffer.alloc(zeile * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) {
    const q = (y * b + x) * 4, z = (h - 1 - y) * zeile + x * 3;
    daten[z] = rgba[q + 2]; daten[z + 1] = rgba[q + 1]; daten[z + 2] = rgba[q];
  }
  const kopf = Buffer.alloc(54);
  kopf.write('BM'); kopf.writeUInt32LE(54 + daten.length, 2); kopf.writeUInt32LE(54, 10);
  kopf.writeUInt32LE(40, 14); kopf.writeInt32LE(b, 18); kopf.writeInt32LE(h, 22); kopf.writeUInt16LE(1, 26); kopf.writeUInt16LE(24, 28);
  kopf.writeUInt32LE(daten.length, 34); kopf.writeInt32LE(2835, 38); kopf.writeInt32LE(2835, 42);
  return Buffer.concat([kopf, daten]);
}

// ---- ICO: kleine Größen als BMP-Eintrag (so lesen es NSIS und alte Windows-Teile sicher), 256 px als PNG
function ico(bilder) {
  const teile = bilder.map((bi) => {
    if (bi.b >= 256) return { b: bi.b, daten: bi.png };
    const maskeZeile = Math.ceil(bi.b / 32) * 4;
    const kopf = Buffer.alloc(40);
    kopf.writeUInt32LE(40, 0); kopf.writeInt32LE(bi.b, 4); kopf.writeInt32LE(bi.b * 2, 8); kopf.writeUInt16LE(1, 12); kopf.writeUInt16LE(32, 14);
    const pix = Buffer.alloc(bi.b * bi.b * 4);
    for (let y = 0; y < bi.b; y++) for (let x = 0; x < bi.b; x++) {
      const q = (y * bi.b + x) * 4, z = ((bi.b - 1 - y) * bi.b + x) * 4;
      pix[z] = bi.rgba[q + 2]; pix[z + 1] = bi.rgba[q + 1]; pix[z + 2] = bi.rgba[q]; pix[z + 3] = bi.rgba[q + 3];
    }
    return { b: bi.b, daten: Buffer.concat([kopf, pix, Buffer.alloc(maskeZeile * bi.b)]) };
  });
  const kopf = Buffer.alloc(6 + 16 * teile.length);
  kopf.writeUInt16LE(1, 2); kopf.writeUInt16LE(teile.length, 4);
  let versatz = kopf.length;
  teile.forEach((t, i) => {
    const e = 6 + i * 16;
    kopf[e] = t.b >= 256 ? 0 : t.b; kopf[e + 1] = t.b >= 256 ? 0 : t.b;
    kopf.writeUInt16LE(1, e + 4); kopf.writeUInt16LE(32, e + 6);
    kopf.writeUInt32LE(t.daten.length, e + 8); kopf.writeUInt32LE(versatz, e + 12);
    versatz += t.daten.length;
  });
  return Buffer.concat([kopf, ...teile.map((t) => t.daten)]);
}

const symbol = (g) => `<div style="width:${g}px;height:${g}px">${svg.replace('<svg ', `<svg width="${g}" height="${g}" `)}</div>`;
const SCHRIFT = "font-family:'Segoe UI','Helvetica Neue',Arial,'Liberation Sans','DejaVu Sans',sans-serif";

// ---- Symbole
const groessen = [16, 24, 32, 48, 64, 128, 256];
const symbole = [];
for (const g of groessen) symbole.push(await rendern(symbol(g), g, g, true));
writeFileSync(`${wurzel}build/icon.ico`, ico(symbole));
writeFileSync(`${wurzel}src/bilder/icon-256.png`, symbole.at(-1).png);
writeFileSync(`${wurzel}build/icon.png`, symbole.at(-1).png);
writeFileSync(`${wurzel}src/bilder/tray.png`, (await rendern(symbol(32), 32, 32, true)).png);
writeFileSync(`${wurzel}src/bilder/tray.ico`, ico([symbole[0], symbole[2]]));

// ---- Seitenleiste (Willkommen / Fertig): Verlauf wie das Symbol, Sprechblasen als Muster
const blasen = [[-20, 190, 90], [110, 250, 70], [20, 300, 50]]
  .map(([x, y, g]) => `<div style="position:absolute;left:${x}px;top:${y}px;width:${g}px;height:${g}px;border-radius:50%;background:rgba(255,255,255,.07)"></div>`).join('');
const seitenleiste = (unten) => `
<div style="position:relative;width:164px;height:314px;background:linear-gradient(160deg,#14b8a6 0%,#2563eb 52%,#312e81 100%);overflow:hidden;${SCHRIFT};color:#fff">
  ${blasen}
  <div style="position:absolute;left:26px;top:30px;width:112px;height:112px;filter:drop-shadow(0 6px 10px rgba(0,0,40,.35))">${symbol(112)}</div>
  <div style="position:absolute;left:0;right:0;top:158px;text-align:center;font-size:19px;font-weight:700;letter-spacing:.2px">KlassenTalk+</div>
  <div style="position:absolute;left:14px;right:14px;top:188px;text-align:center;font-size:11.5px;line-height:1.35;opacity:.9">Der Chat für<br>unsere Klasse</div>
  <div style="position:absolute;left:0;right:0;bottom:16px;text-align:center;font-size:10px;opacity:.75">${unten}</div>
</div>`;
writeFileSync(`${wurzel}build/installerSidebar.bmp`, bmp(await rendern(seitenleiste('Ohne Admin-Rechte'), 164, 314)));
writeFileSync(`${wurzel}build/uninstallerSidebar.bmp`, bmp(await rendern(seitenleiste('Schade, dass du gehst'), 164, 314)));
// Kopfbild: sitzt rechts im weißen Kopf der Seiten
writeFileSync(`${wurzel}build/installerHeader.bmp`, bmp(await rendern(`
<div style="width:150px;height:57px;background:#fff;display:flex;align-items:center;justify-content:flex-end;gap:8px;padding-right:10px;box-sizing:border-box;${SCHRIFT}">
  <span style="font-size:14px;font-weight:700;color:#1e2a4a">KlassenTalk+</span>${symbol(40)}
</div>`, 150, 57)));

await browser.close();
console.log('Bilder fertig in build/ und src/bilder/');
