// Tests für die Link-Vorschau (Adressprüfung und HTML-Lesen). Start: node --test supabase/functions/_shared/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entitiesLesen, ipGesperrt, metaLesen, urlPruefen } from './vorschau.ts';

test('nicht öffentliche IP-Adressen werden gesperrt', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', 'ff02::1', 'kein-ip']) {
    assert.equal(ipGesperrt(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '93.184.216.34', '2606:4700:4700::1111', '::ffff:8.8.8.8']) {
    assert.equal(ipGesperrt(ip), false, ip);
  }
});

test('urlPruefen: nur öffentliche Webadressen', () => {
  assert.equal(urlPruefen('https://example.org/seite?x=1')?.hostname, 'example.org');
  assert.equal(urlPruefen('http://example.org')?.protocol, 'http:');
  for (const s of ['ftp://example.org', 'javascript:alert(1)', 'file:///etc/passwd', 'https://user:pw@example.org', 'https://example.org:8080', 'http://localhost/x',
    'http://127.0.0.1/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.0.0.1/', 'http://intern/', 'http://nas.local/', 'http://metadata.internal/', 'kein link', '']) {
    assert.equal(urlPruefen(s), null, s);
  }
  assert.equal(urlPruefen(`https://example.org/${'a'.repeat(2100)}`), null, 'zu lang');
});

test('metaLesen: Open Graph, Rückfall auf title/description, Entities, Kürzen', () => {
  const og = metaLesen('<html><head><title>Alt</title><meta property="og:title" content="Mathe &amp; Co &#228;"><meta property=og:description content=\'Eine "Beschreibung"\'><meta property="og:site_name" content="Beispiel"></head></html>');
  assert.deepEqual(og, { titel: 'Mathe & Co ä', beschreibung: 'Eine "Beschreibung"', seite: 'Beispiel' });
  const roh = metaLesen('<title>\n Nur Titel \n</title><meta name="description" content="Kurz">');
  assert.deepEqual(roh, { titel: 'Nur Titel', beschreibung: 'Kurz', seite: '' });
  assert.equal(metaLesen('<html><body>nichts</body></html>'), null);
  assert.equal(metaLesen(`<title>${'x'.repeat(500)}</title>`)?.titel.length, 120);
  // Skripte und Kommentare werden nicht gelesen
  assert.equal(metaLesen('<!-- <title>Kommentar</title> --><script>var a="<title>Skript</title>"</script><title>Echt</title>')?.titel, 'Echt');
});

test('entitiesLesen: ungültige Zeichen verschwinden, Unbekanntes bleibt', () => {
  assert.equal(entitiesLesen('&lt;b&gt; &#x41; &#65; &unbekannt; &#0; &#xD800;'), '<b> A A &unbekannt;  ');
});
