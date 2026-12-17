#!/usr/bin/env python3
# Erzeugt die animierten Namensschild-Bilder app/img/schilder/{usa,stadt,schild}.svg (eigene Designs).
# Animation über CSS in der SVG-Datei; bei prefers-reduced-motion steht alles still.
# Start: python3 tools/namensschilder.py
# SPDX-License-Identifier: AGPL-3.0-or-later
import math, random, pathlib

W, H = 300, 64
ZIEL = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'img' / 'schilder'
RUHE = '@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }'

def kopf(stil, defs=''):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMaxYMid slice">'
            f'<style>{stil}{RUHE}</style><defs>{defs}</defs>')

def f(x): return f'{x:.1f}'.rstrip('0').rstrip('.')

# ------------------------------------------------------------------ Sternenbanner
def usa():
    lam, frames, per = 150.0, 8, 3.2
    amp = lambda x: 1.6 + 3.2 * (x / W)
    dy = lambda x, ph: amp(x) * math.sin(2 * math.pi * x / lam - ph)
    xs = [i * W / 24 for i in range(25)]
    top, h = -6.0, (H + 12) / 13
    def pfad(y0, y1, x0=0, x1=W, ph=0):
        pts = [x for x in xs if x0 < x < x1]
        pts = [x0] + pts + [x1]
        o = [f'{f(x)},{f(y0 + dy(x, ph))}' for x in pts]
        u = [f'{f(x)},{f(y1 + dy(x, ph))}' for x in reversed(pts)]
        return 'M' + ' L'.join(o) + ' L' + ' L'.join(u) + ' Z'
    stil, koerper = [], []
    def welle(name, y0, y1, x0=0, x1=W):
        kf = ' '.join(f'{round(100 * k / frames)}% {{ d: path("{pfad(y0, y1, x0, x1, 2 * math.pi * k / frames)}"); }}' for k in range(frames + 1))
        stil.append(f'@keyframes {name} {{ {kf} }} .{name} {{ animation: {name} {per}s linear infinite; }}')
        return pfad(y0, y1, x0, x1, 0)
    for i in range(13):
        farbe = 'url(#rot)' if i % 2 == 0 else 'url(#weiss)'
        koerper.append(f'<path class="s{i}" fill="{farbe}" d="{welle(f"s{i}", top + i * h, top + (i + 1) * h + .4)}"/>')
    cx0 = 186
    koerper.append(f'<path class="feld" fill="url(#blau)" d="{welle("feld", top, top + 7 * h, cx0, W)}"/>')
    # Sterne im Feld (versetzte Reihen), bewegen sich mit der Welle und funkeln
    stern = 'M0,-2.6 L.62,-.85 L2.47,-.8 L1,.32 L1.53,2.1 L0,1.05 L-1.53,2.1 L-1,.32 L-2.47,-.8 L-.62,-.85 Z'
    random.seed(4)
    sterne = []
    for r in range(5):
        n = 6 if r % 2 == 0 else 5
        for c in range(n):
            x = cx0 + 9 + c * 18.5 + (0 if r % 2 == 0 else 9.2)
            y = top + 5.5 + r * 7.3
            name = f'st{len(sterne)}'
            kf = ' '.join(f'{round(100 * k / frames)}% {{ transform: translate({f(x)}px,{f(y + dy(x, 2 * math.pi * k / frames))}px); }}' for k in range(frames + 1))
            stil.append(f'@keyframes {name} {{ {kf} }} .{name} {{ animation: {name} {per}s linear infinite; }}')
            d = f'{random.uniform(0, 3):.2f}'
            sterne.append(f'<g class="{name}" transform="translate({f(x)},{f(y)})"><path class="funkel" style="animation-delay:-{d}s" d="{stern}" fill="#fff"/></g>')
    koerper += sterne
    # Licht und Schatten der Falten: wandert mit der Welle
    stil.append(f'.licht {{ animation: licht {per}s linear infinite; }} @keyframes licht {{ to {{ transform: translateX({lam}px); }} }}')
    stil.append('.funkel { transform-box: fill-box; transform-origin: center; animation: funkel 2.6s ease-in-out infinite; } '
                '@keyframes funkel { 0%,100% { opacity: .75; transform: scale(.8); } 45% { opacity: 1; transform: scale(1.35) rotate(36deg); filter: drop-shadow(0 0 1.6px #fff); } }')
    stil.append('.glanz { animation: glanz 5.5s ease-in-out infinite; } @keyframes glanz { 0% { transform: translateX(-120px); } 60%,100% { transform: translateX(340px); } }')
    stopps = ''.join(f'<stop offset="{k/16:.3f}" stop-color="{"#fff" if math.cos(2*math.pi*k/16) < 0 else "#000"}" stop-opacity="{abs(math.cos(2*math.pi*k/16))*.32:.3f}"/>' for k in range(17))
    defs = ('<linearGradient id="rot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c8253a"/><stop offset="1" stop-color="#9c1428"/></linearGradient>'
            '<linearGradient id="weiss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf8f2"/><stop offset="1" stop-color="#dcd5c8"/></linearGradient>'
            '<linearGradient id="blau" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#28408f"/><stop offset="1" stop-color="#16245a"/></linearGradient>'
            f'<linearGradient id="falten" gradientUnits="userSpaceOnUse" x1="{f(-lam/4)}" y1="0" x2="{f(lam*3/4)}" y2="0" spreadMethod="repeat">{stopps}</linearGradient>'
            '<linearGradient id="streif" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>'
            '<linearGradient id="rand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset=".25" stop-color="#000" stop-opacity="0"/><stop offset=".75" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></linearGradient>')
    svg = kopf(' '.join(stil), defs) + '<rect width="300" height="64" fill="#5c0f1b"/>' + ''.join(koerper)
    svg += f'<rect class="licht" x="{-lam}" y="-10" width="{W + 2*lam}" height="{H+20}" fill="url(#falten)"/>'
    svg += '<rect class="glanz" x="0" y="-10" width="60" height="84" fill="url(#streif)" transform="skewX(-20)"/>'
    svg += '<rect width="300" height="64" fill="url(#rand)"/></svg>'
    return svg

# ------------------------------------------------------------------ Stadt bei Nacht
def stadt():
    random.seed(11)
    stil = ['.stern { animation: blink 3s ease-in-out infinite; } @keyframes blink { 50% { opacity: .2; } }',
            '.fa { animation: licht var(--t) steps(1, end) infinite; } @keyframes licht { 0% { opacity: 1; } 40% { opacity: .1; } 70% { opacity: 1; } }',
            '.fb { animation: licht2 var(--t) steps(1, end) infinite; } @keyframes licht2 { 0% { opacity: .1; } 30% { opacity: 1; } 85% { opacity: .1; } }',
            '.antenne { animation: rot 1.6s ease-in-out infinite; } @keyframes rot { 50% { opacity: .15; } }',
            '.dunst { animation: dunst 18s linear infinite; } @keyframes dunst { to { transform: translateX(-150px); } }',
            '.mondschein { animation: schein 6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; } @keyframes schein { 50% { opacity: .7; transform: scale(1.08); } }']
    t = ['<rect width="300" height="64" fill="url(#himmel)"/>', '<ellipse cx="190" cy="70" rx="170" ry="26" fill="url(#horizont)"/>']
    for _ in range(38):
        x, y, r = random.uniform(60, 298), random.uniform(1, 34), random.uniform(.25, .75)
        t.append(f'<circle class="stern" style="animation-delay:-{random.uniform(0,3):.2f}s;animation-duration:{random.uniform(2,5):.1f}s" cx="{f(x)}" cy="{f(y)}" r="{r:.2f}" fill="#fff" opacity="{random.uniform(.5,1):.2f}"/>')
    t.append('<circle class="mondschein" cx="262" cy="15" r="17" fill="url(#halo)"/>')
    t.append('<circle cx="262" cy="15" r="6.5" fill="url(#mond)"/><circle cx="260" cy="13.5" r="1.3" fill="#d9cfb0" opacity=".6"/><circle cx="264.2" cy="17" r=".9" fill="#d9cfb0" opacity=".5"/><circle cx="263.5" cy="12" r=".6" fill="#d9cfb0" opacity=".5"/>')
    def reihe(farbe, hmin, hmax, wmin, wmax, fenster, start=40, deck=1.0):
        x = start
        while x < W:
            w = random.uniform(wmin, wmax); h = random.uniform(hmin, hmax)
            y = H - h
            t.append(f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h + 1)}" fill="{farbe}" opacity="{deck}"/>')
            if random.random() < .3:  # Dachaufbau
                t.append(f'<rect x="{f(x + w*.3)}" y="{f(y - 3)}" width="{f(w*.4)}" height="3.2" fill="{farbe}" opacity="{deck}"/>')
            if fenster:
                for fy in range(int(y + 3), H - 2, 4):
                    for fx in range(int(x + 2), int(x + w - 2), 3):
                        if random.random() < .55:
                            k = random.choice(['fa', 'fb', None, None])
                            o = f'{random.uniform(.55,1):.2f}'
                            st = f' class="{k}" style="--t:{random.uniform(5,14):.1f}s;animation-delay:-{random.uniform(0,14):.1f}s"' if k else ''
                            t.append(f'<rect{st} x="{fx}" y="{fy}" width="1.5" height="2" fill="{fenster}" opacity="{o}"/>')
            x += w + random.uniform(.5, 2.5)
    reihe('#3a2f6b', 22, 44, 8, 16, None, 30, .75)
    t.append('<rect class="dunst" x="0" y="34" width="600" height="18" fill="url(#dunstverlauf)"/>')
    reihe('#1c1d45', 16, 34, 9, 18, '#c9a6ff', 34, .95)
    # Hochhaus mit Antenne
    t.append('<rect x="214" y="6" width="15" height="60" fill="#0b0d22"/><rect x="219" y="1" width="5" height="6" fill="#0b0d22"/><rect x="221.2" y="-4" width=".8" height="6" fill="#0b0d22"/>')
    t.append('<circle class="antenne" cx="221.6" cy="-3.6" r="1.3" fill="#ff3b3b"/><circle class="antenne" cx="221.6" cy="-3.6" r="3.2" fill="#ff3b3b" opacity=".35"/>')
    for fy in range(10, 62, 4):
        for fx in (216.5, 220.5, 224.5):
            if random.random() < .6:
                t.append(f'<rect class="{random.choice(["fa","fb"])}" style="--t:{random.uniform(6,15):.1f}s;animation-delay:-{random.uniform(0,15):.1f}s" x="{fx}" y="{fy}" width="2" height="2.2" fill="#ffd36b"/>')
    reihe('#0a0b1c', 8, 24, 10, 20, '#ffcf66', 38, 1)
    defs = ('<linearGradient id="himmel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050822"/><stop offset=".55" stop-color="#1c1850"/><stop offset="1" stop-color="#4b2466"/></linearGradient>'
            '<radialGradient id="horizont"><stop offset="0" stop-color="#ff7ab8" stop-opacity=".45"/><stop offset="1" stop-color="#ff7ab8" stop-opacity="0"/></radialGradient>'
            '<radialGradient id="halo"><stop offset="0" stop-color="#fff6d8" stop-opacity=".55"/><stop offset=".4" stop-color="#fff6d8" stop-opacity=".18"/><stop offset="1" stop-color="#fff6d8" stop-opacity="0"/></radialGradient>'
            '<radialGradient id="mond" cx=".4" cy=".35"><stop offset="0" stop-color="#fffbea"/><stop offset="1" stop-color="#e9dfbc"/></radialGradient>'
            '<linearGradient id="dunstverlauf" x1="0" y1="0" x2="1" y2="0" spreadMethod="repeat"><stop offset="0" stop-color="#a77bd6" stop-opacity="0"/><stop offset=".25" stop-color="#a77bd6" stop-opacity=".22"/><stop offset=".5" stop-color="#a77bd6" stop-opacity="0"/><stop offset=".75" stop-color="#a77bd6" stop-opacity=".18"/><stop offset="1" stop-color="#a77bd6" stop-opacity="0"/></linearGradient>')
    return kopf(' '.join(stil), defs) + ''.join(t) + '</svg>'

# ------------------------------------------------------------------ Dunkles Schild
def schild():
    random.seed(23)
    stil = ['.glut { animation: glut 5s ease-in-out infinite alternate; mix-blend-mode: screen; } @keyframes glut { from { transform: translateX(-30px); } to { transform: translateX(200px); } }',
            '.kante { animation: puls 2.4s ease-in-out infinite; } @keyframes puls { 50% { opacity: .35; } }',
            '.funke { animation: funke var(--t) linear infinite; transform-box: fill-box; } @keyframes funke { 0% { transform: translate(0,0); opacity: 0; } 10% { opacity: 1; } 100% { transform: translate(var(--dx), -46px); opacity: 0; } }',
            '.auge { animation: auge 3.2s ease-in-out infinite; } @keyframes auge { 50% { opacity: .45; } }']
    platte = '96,4 290,4 298,12 298,52 290,60 96,60 86,50 86,14'
    innen = '102,9 286,9 292,15 292,49 286,55 102,55 94,47 94,17'
    t = ['<rect width="300" height="64" fill="#050506"/>',
         f'<polygon points="{platte}" fill="url(#metall)"/>',
         f'<polygon points="{platte}" fill="#fff" filter="url(#buerste)" opacity=".07"/>',
         f'<polygon points="{innen}" fill="url(#innen)" stroke="#2b2b31" stroke-width=".8"/>',
         '<polyline points="94,17 102,9 286,9 292,15" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width=".7"/>',
         '<polyline points="292,49 286,55 102,55 94,47" fill="none" stroke="#000" stroke-opacity=".7" stroke-width=".9"/>']
    # Rillen und Nieten
    for y in (22, 42):
        t.append(f'<line x1="110" y1="{y}" x2="280" y2="{y}" stroke="#000" stroke-opacity=".6" stroke-width=".8"/><line x1="110" y1="{y+.8}" x2="280" y2="{y+.8}" stroke="#fff" stroke-opacity=".06" stroke-width=".5"/>')
    for x, y in ((100, 12), (100, 52), (288, 12), (288, 52), (195, 12), (195, 52)):
        t.append(f'<circle cx="{x}" cy="{y}" r="1.6" fill="url(#niete)"/>')
    # Emblem: eigenes Zeichen (Dreieck mit Klinge), rot glimmend
    t.append('<g transform="translate(240,32)"><polygon points="0,-15 13,9 -13,9" fill="none" stroke="#3a0c10" stroke-width="2.4"/>'
             '<polygon class="auge" points="0,-15 13,9 -13,9" fill="none" stroke="#ff2b3a" stroke-width=".9" filter="url(#gluehen)"/>'
             '<path d="M0,-8 L2.2,2 L0,6 L-2.2,2 Z" fill="#ff2b3a" class="auge" filter="url(#gluehen)"/></g>')
    # Kratzer
    for _ in range(9):
        x, y, l, a = random.uniform(110, 285), random.uniform(12, 52), random.uniform(6, 22), random.uniform(-.5, .3)
        t.append(f'<line x1="{f(x)}" y1="{f(y)}" x2="{f(x + l*math.cos(a))}" y2="{f(y + l*math.sin(a))}" stroke="#fff" stroke-opacity="{random.uniform(.05,.14):.2f}" stroke-width=".35"/>')
    t.append('<ellipse class="glut" cx="90" cy="34" rx="70" ry="46" fill="url(#rotglut)"/>')
    t.append(f'<polygon class="kante" points="{platte}" fill="none" stroke="#ff2233" stroke-width="1" filter="url(#gluehen)"/>')
    for _ in range(12):
        x = random.uniform(110, 296)
        t.append(f'<circle class="funke" style="--t:{random.uniform(2.2,4.5):.1f}s;--dx:{random.uniform(-10,10):.0f}px;animation-delay:-{random.uniform(0,4.5):.1f}s" cx="{f(x)}" cy="{f(random.uniform(56,64))}" r="{random.uniform(.4,.9):.2f}" fill="{random.choice(["#ff3b2f","#ff7a3a","#ffb15e"])}"/>')
    defs = ('<linearGradient id="metall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26262c"/><stop offset=".45" stop-color="#121216"/><stop offset="1" stop-color="#1b1b20"/></linearGradient>'
            '<linearGradient id="innen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#18181d"/><stop offset=".6" stop-color="#0c0c0f"/><stop offset="1" stop-color="#141418"/></linearGradient>'
            '<radialGradient id="niete" cx=".35" cy=".35"><stop offset="0" stop-color="#6a6a74"/><stop offset="1" stop-color="#16161a"/></radialGradient>'
            '<radialGradient id="rotglut"><stop offset="0" stop-color="#ff1e2d" stop-opacity=".75"/><stop offset=".45" stop-color="#b3000f" stop-opacity=".35"/><stop offset="1" stop-color="#600" stop-opacity="0"/></radialGradient>'
            '<filter id="buerste" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency="1.2 .02" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.4 -.4"/><feComposite in2="SourceGraphic" operator="in"/></filter>'
            '<filter id="gluehen" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>')
    return kopf(' '.join(stil), defs) + ''.join(t) + '</svg>'

if __name__ == '__main__':
    ZIEL.mkdir(parents=True, exist_ok=True)
    for name, bau in (('usa', usa), ('stadt', stadt), ('schild', schild)):
        (ZIEL / f'{name}.svg').write_text(bau() + '\n', encoding='utf-8')
        print('geschrieben', ZIEL / f'{name}.svg')
