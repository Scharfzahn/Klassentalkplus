-- Der Befehl /würfel entfällt (wird nicht mehr vorgeschlagen und vom Server nicht mehr ausgeführt).
-- Die Zeile bleibt stehen (Verweise von alten Bot-Nachrichten), nur abgeschaltet.
-- SPDX-License-Identifier: AGPL-3.0-or-later
update public.bots set enabled = false where slug = 'wuerfel';
