-- 0009: Bots /mute (Moderation, Alias /stumm) und /sticker (nur Admins). Die Ausführung steckt in der Edge Function "bot".
-- SPDX-License-Identifier: AGPL-3.0-or-later
insert into public.bots (slug, display_name, command, aliases, description, usage, min_role) values
  ('mute',    'Stumm',   'mute',    '{stumm}', 'Schaltet jemanden für eine Zeit stumm (höchstens 7 Tage). "aus" hebt es auf.', '/mute Name [Dauer], z. B. /mute Lena 10m', 'moderator'),
  ('sticker', 'Sticker', 'sticker', '{}',      'Stellt die Sticker-Pause und das Hinzufügen für Mitglieder ein.', '/sticker [an | aus | 30 | upload an | upload aus | status]', 'admin')
on conflict (slug) do nothing;
