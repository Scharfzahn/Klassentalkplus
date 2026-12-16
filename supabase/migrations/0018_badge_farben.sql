-- Badge-Farben: Magenta und Türkis kommen dazu (die alten Farbwörter bleiben gültig).
alter table public.badges drop constraint badges_color_check;
alter table public.badges add constraint badges_color_check
  check (color in ('primaer', 'gruen', 'rot', 'gelb', 'blau', 'lila', 'magenta', 'tuerkis'));

-- Die festen Badges im neuen Look: abwechselnd Magenta und Türkis.
update public.badges set color = 'magenta' where key in ('klassensprecher', 'event_held', 'aura_50');
update public.badges set color = 'tuerkis' where key in ('helfer', 'neu_dabei', 'aura_10');
