// Erzeugt die PNG-Symbole aus app/img/icon.svg (einmalig; Ergebnis liegt im Repo).
// Start: node scripts/make-icons.mjs   (braucht Playwright)
// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const wurzel = fileURLToPath(new URL('../app/img/', import.meta.url));
const svg = readFileSync(`${wurzel}icon.svg`, 'utf8');
const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace('</svg>', '');

const browser = await chromium.launch();
async function png(datei, groesse, html) {
  const page = await browser.newPage({ viewport: { width: groesse, height: groesse }, deviceScaleFactor: 1 });
  await page.setContent(`<body style="margin:0;background:transparent">${html}</body>`);
  await page.screenshot({ path: `${wurzel}${datei}`, omitBackground: true });
  await page.close();
}
const normal = (g) => `<svg xmlns="http://www.w3.org/2000/svg" width="${g}" height="${g}" viewBox="0 0 512 512">${inner}</svg>`;
// "maskable": randlos gefüllt, Motiv in der inneren 70 %-Zone
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#5865f2"/><g transform="translate(76.8 76.8) scale(0.7)">${inner.replace(/<rect[^>]*\/>/g, '')}</g></svg>`;
await png('icon-192.png', 192, normal(192));
await png('icon-512.png', 512, normal(512));
await png('icon-180.png', 180, normal(180));
await png('icon-maskable-512.png', 512, maskable);
await browser.close();
