// Einstellungen → „Mitteilungen“ (9d): Gerät ein-/ausschalten, was ich bekomme (Erwähnungen, Ankündigungen, Shop-News, einzelne Kanäle),
// Hinweis fürs iPhone und „Test senden“. Die Push-Einstellungen laden für sich (push.js): fehlt Migration 0037, bleibt der Rest heil.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { icon } from './icons.js';
import * as push from './push.js';
import { shopPingSchalter } from './ui-einfuehrung.js';
import { el, haptik, toast } from './util.js';

let zaehler = 0;

/** Ein Schalter mit Titel und Erklärung. speichern(an) wirft bei Fehlern; dann springt der Schalter zurück. */
function schalter(titel, hilfe, an, speichern, gesperrt = false) {
  const id = `push-${++zaehler}`;
  const box = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id, disabled: gesperrt });
  box.checked = an;
  box.addEventListener('change', async () => {
    const neu = box.checked;
    box.disabled = true;
    haptik('tipp');
    try { await speichern(neu); haptik('erfolg'); } catch (e) { box.checked = !neu; haptik('fehler'); toast(e.message, 'fehler'); }
    box.disabled = gesperrt;
  });
  return el('label', { class: 'schalter-zeile', for: id }, [
    el('span', { class: 'verw-zeile__text' }, [el('strong', { text: titel }), hilfe && el('small', { text: hilfe })]),
    box,
  ]);
}

/** Der Abschnitt „Mitteilungen“ für die Einstellungen. */
export function pushAbschnitt() {
  const kopf = el('h4', { text: 'Mitteilungen' });
  const wurzel = el('section', { class: 'verw-abschnitt push', 'aria-label': 'Mitteilungen' }, [kopf]);
  const geraet = el('div', { class: 'push__geraet' });
  const einst = el('div', { class: 'push__einst' });
  wurzel.append(geraet, einst);
  let stand = null; // Ergebnis von push.laden()
  let weg = false;

  async function geraetZeigen() {
    const u = push.unterstuetzung();
    const sub = await push.abo();
    if (weg) return;
    const an = !!sub && push.berechtigung() === 'granted';
    const text = (t, klasse = 'verw-hilfe') => el('p', { class: klasse, text: t });
    const knoepfe = [];
    let hinweis;
    if (!u.ok) {
      hinweis = u.grund === 'ios-app'
        ? text('Auf dem iPhone und iPad gibt es Mitteilungen nur, wenn du KlassenTalk+ zum Home-Bildschirm hinzufügst (Teilen-Symbol → „Zum Home-Bildschirm“, ab iOS 16.4) und die App von dort öffnest.', 'verw-hinweis')
        : text('Dieser Browser kann keine Mitteilungen empfangen.', 'verw-hinweis');
    } else if (push.berechtigung() === 'denied') {
      hinweis = text('Mitteilungen sind für diese Seite blockiert. Erlaube sie in den Einstellungen deines Browsers (beim Schloss neben der Adresse) und lade die App neu.', 'verw-hinweis');
    } else {
      hinweis = text(an ? 'Dieses Gerät bekommt Mitteilungen.' : 'Dieses Gerät bekommt keine Mitteilungen.', 'verw-hinweis');
      const taste = el('button', { class: `btn btn--voll${an ? '' : ' btn--primaer'}`, type: 'button', 'data-push': an ? 'aus' : 'an' }, [icon('glocke'), an ? 'Auf diesem Gerät ausschalten' : 'Mitteilungen einschalten']);
      taste.addEventListener('click', async () => {
        taste.disabled = true;
        haptik('tipp');
        try {
          if (an) await push.ausschalten(); else await push.einschalten();
          haptik('erfolg');
          toast(an ? 'Mitteilungen sind auf diesem Gerät aus.' : 'Mitteilungen sind eingeschaltet.', 'ok');
        } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
        stand = await push.laden(chat.state.meId);
        await geraetZeigen();
        einstellungenZeigen();
      });
      knoepfe.push(taste);
      if (an) {
        const test = el('button', { class: 'btn btn--voll', type: 'button', 'data-push': 'test', text: 'Test senden' });
        test.addEventListener('click', async () => {
          test.disabled = true;
          haptik('tipp');
          try {
            const r = await push.testSenden();
            if (!r.geraete) toast('Dieses Gerät ist noch nicht angemeldet. Schalte es aus und wieder ein.', 'fehler');
            else if (!r.gesendet) { haptik('fehler'); toast('Die Test-Mitteilung ist nicht angekommen. Schalte das Gerät aus und wieder ein.', 'fehler'); }
            else { haptik('erfolg'); toast(`Test gesendet an ${r.gesendet} ${r.gesendet === 1 ? 'Gerät' : 'Geräte'}.`, 'ok'); }
          } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
          test.disabled = false;
        });
        knoepfe.push(test);
      }
    }
    geraet.replaceChildren(hinweis, ...(knoepfe.length ? [el('div', { class: 'verw-knoepfe' }, knoepfe)] : []));
  }

  function einstellungenZeigen() {
    if (weg) return;
    const da = stand?.da === true;
    if (!stand) { einst.replaceChildren(el('p', { class: 'verw-hilfe', text: 'Lädt …' })); return; }
    const kanaele = chat.state.kanaele.filter((k) => k.kind !== 'voice' && !k.is_announcement);
    einst.replaceChildren(...[
      !da && el('p', { class: 'verw-hinweis', text: 'Die Mitteilungs-Einstellungen gibt es erst mit Migration 0037.' }),
      schalter('Erwähnungen', 'Wenn dich jemand mit @Name oder in einer Gruppe (@Moderation, @Admins, @alle) erwähnt.', stand.erwaehnungen,
        async (an) => { await push.einstellungSetzen(chat.state.meId, { push_erwaehnungen: an }); stand.erwaehnungen = an; }, !da),
      schalter('Ankündigungen', 'Wenn in einem Ankündigungskanal etwas Neues steht.', stand.ankuendigungen,
        async (an) => { await push.einstellungSetzen(chat.state.meId, { push_ankuendigungen: an }); stand.ankuendigungen = an; }, !da),
      shopPingSchalter('einst-shop'),
      kanaele.length > 0 && el('h5', { class: 'push__titel', text: 'Alle Nachrichten aus diesen Kanälen' }),
      ...kanaele.map((k) => schalter(`#${k.name}`, null, stand.kanaele.has(k.id),
        async (an) => { await push.kanalSetzen(k.id, an); if (an) stand.kanaele.add(k.id); else stand.kanaele.delete(k.id); }, !da)),
      el('p', { class: 'verw-hilfe', text: 'In der Mitteilung steht nie der Text der Nachricht, nur wo etwas passiert ist. Mitteilungen schaltest du je Gerät oben ein oder aus; beim Abmelden endet der Empfang auf diesem Gerät.' }),
    ].filter(Boolean)); // false/null würden sonst als Text „false“ erscheinen
  }

  einstellungenZeigen();
  geraetZeigen();
  push.laden(chat.state.meId).then((s) => { stand = s; einstellungenZeigen(); });
  return { knoten: wurzel, ende: () => { weg = true; } };
}
