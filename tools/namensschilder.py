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
    # Echte Maße (Höhe 1, Breite 1,9; Feld 7/13 hoch, 0,76 breit; 50 Sterne in 9 Reihen), Feld rechts oben (Mast rechts,
    # wie die Flagge auf der rechten Seite von Fahrzeugen). Zwei laufende Wellen überlagert, Licht und Schatten folgen ihnen.
    T, frames = 3.6, 24
    FH = 84.0; top = -10.0; sh = FH / 13
    mast = W + 2
    wellen = ((150.0, 1, 3.4), (75.0, 3, 1.5))  # Wellenlänge, Durchläufe je T, Höhe (am freien Ende)
    def dy(x, k):
        frei = 0.25 + 0.75 * min(1, (mast - x) / W)  # am Mast ruhig, zum freien Ende stärker
        return frei * sum(a * math.sin(2 * math.pi * (x / lam + n * k / frames)) for lam, n, a in wellen)
    xs = [i * W / 30 for i in range(31)]
    def pfad(y0, y1, x0, x1, k):
        pts = [x0] + [x for x in xs if x0 < x < x1] + [x1]
        o = [f'{f(x)},{f(y0 + dy(x, k))}' for x in pts]
        u = [f'{f(x)},{f(y1 + dy(x, k))}' for x in reversed(pts)]
        return 'M' + ' L'.join(o) + ' L' + ' L'.join(u) + ' Z'
    stil, koerper = [], []
    def welle(name, y0, y1, x0=0, x1=W):
        kf = ' '.join(f'{100 * k / frames:.3f}% {{ d: path("{pfad(y0, y1, x0, x1, k)}"); }}' for k in range(frames + 1))
        stil.append(f'@keyframes {name} {{ {kf} }} .{name} {{ animation: {name} {T}s linear infinite; }}')
        return pfad(y0, y1, x0, x1, 0)
    for i in range(13):
        farbe = '#b22234' if i % 2 == 0 else '#f7f4ee'
        koerper.append(f'<path class="s{i}" fill="{farbe}" d="{welle(f"s{i}", top + i * sh, top + (i + 1) * sh + .35)}"/>')
    fw = 0.76 * FH; cx0 = W - fw
    koerper.append(f'<path class="feld" fill="#3c3b6e" d="{welle("feld", top, top + 7 * sh + .2, cx0, W)}"/>')
    # 50 Sterne: 9 Reihen, abwechselnd 6 und 5, in 11 Spalten (jede Spalte bewegt sich mit der Welle)
    r = 0.0308 * FH
    stern = ' '.join(f'{f(r * math.sin(math.radians(36 * j)) * (1 if j % 2 == 0 else .382))},{f(-r * math.cos(math.radians(36 * j)) * (1 if j % 2 == 0 else .382))}' for j in range(10))
    random.seed(4)
    fh = 7 * sh
    for c in range(11):
        x = cx0 + fw * (c + 1) / 12
        name = f'sp{c}'
        kf = ' '.join(f'{100 * k / frames:.3f}% {{ transform: translate(0,{f(dy(x, k))}px); }}' for k in range(frames + 1))
        stil.append(f'@keyframes {name} {{ {kf} }} .{name} {{ animation: {name} {T}s linear infinite; }}')
        teile = []
        for zeile in range(9):
            if (zeile + c) % 2: continue
            y = top + fh * (zeile + 1) / 10
            teile.append(f'<polygon class="funkel" style="animation-delay:-{random.uniform(0, 4):.2f}s" transform="translate({f(x)},{f(y)})" points="{stern}" fill="#fff"/>')
        koerper.append(f'<g class="{name}">' + ''.join(teile) + '</g>')
    # Falten: Licht/Schatten je Welle (Ableitung der Welle), wandert mit ihr
    for i, (lam, n, a) in enumerate(wellen):
        stopps = ''.join(f'<stop offset="{j/24:.3f}" stop-color="{"#fff" if math.cos(2*math.pi*j/24) > 0 else "#000"}" stop-opacity="{abs(math.cos(2*math.pi*j/24)) * (.30 if i == 0 else .2):.3f}"/>' for j in range(25))
        koerper.append(f'<linearGradient id="falte{i}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="{f(lam)}" y2="0" spreadMethod="repeat">{stopps}</linearGradient>')
        stil.append(f'.licht{i} {{ animation: licht{i} {T / n:.3f}s linear infinite; }} @keyframes licht{i} {{ to {{ transform: translateX({f(-lam)}px); }} }}')
        koerper.append(f'<rect class="licht{i}" x="0" y="-12" width="{f(W + lam)}" height="{H + 24}" fill="url(#falte{i})" style="mix-blend-mode:soft-light"/>')
        koerper.append(f'<rect class="licht{i}" x="0" y="-12" width="{f(W + lam)}" height="{H + 24}" fill="url(#falte{i})" opacity=".45"/>')
    stil.append('.funkel { transform-box: fill-box; transform-origin: center; animation: funkel 4s ease-in-out infinite; } '
                '@keyframes funkel { 0%,100% { opacity: .9; } 50% { opacity: 1; filter: drop-shadow(0 0 1.2px #fff); } }')
    defs = ('<filter id="stoff" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency="1.8 2.4" numOctaves="1" seed="7"/>'
            '<feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.1 .62"/></filter>'
            '<linearGradient id="rand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".3"/><stop offset=".2" stop-color="#000" stop-opacity="0"/><stop offset=".8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>'
            '<linearGradient id="mastlicht" x1="0" y1="0" x2="1" y2="0"><stop offset=".8" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient>')
    svg = kopf(' '.join(stil), defs) + '<rect width="300" height="64" fill="#7d1625"/>' + ''.join(koerper)
    svg += '<rect width="300" height="64" filter="url(#stoff)" opacity=".18"/>'
    svg += '<rect width="300" height="64" fill="url(#rand)"/><rect width="300" height="64" fill="url(#mastlicht)"/></svg>'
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
    reihe('#9a3d86', 22, 44, 8, 16, None, 30, .7)
    t.append('<rect class="dunst" x="0" y="34" width="600" height="18" fill="url(#dunstverlauf)"/>')
    reihe('#4a1a55', 16, 34, 9, 18, '#ffc2dc', 34, .95)
    # Hochhaus mit Antenne
    t.append('<rect x="214" y="6" width="15" height="60" fill="#1e0c26"/><rect x="219" y="1" width="5" height="6" fill="#1e0c26"/><rect x="221.2" y="-4" width=".8" height="6" fill="#1e0c26"/>')
    t.append('<circle class="antenne" cx="221.6" cy="-3.6" r="1.3" fill="#ff3b3b"/><circle class="antenne" cx="221.6" cy="-3.6" r="3.2" fill="#ff3b3b" opacity=".35"/>')
    for fy in range(10, 62, 4):
        for fx in (216.5, 220.5, 224.5):
            if random.random() < .6:
                t.append(f'<rect class="{random.choice(["fa","fb"])}" style="--t:{random.uniform(6,15):.1f}s;animation-delay:-{random.uniform(0,15):.1f}s" x="{fx}" y="{fy}" width="2" height="2.2" fill="#ffd9b0"/>')
    reihe('#170818', 8, 24, 10, 20, '#ffd1a1', 38, 1)
    defs = ('<linearGradient id="himmel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a0a33"/><stop offset=".45" stop-color="#5c1f6e"/><stop offset=".8" stop-color="#d44a8f"/><stop offset="1" stop-color="#ff8fb5"/></linearGradient>'
            '<radialGradient id="horizont"><stop offset="0" stop-color="#ffb3cf" stop-opacity=".7"/><stop offset="1" stop-color="#ffb3cf" stop-opacity="0"/></radialGradient>'
            '<radialGradient id="halo"><stop offset="0" stop-color="#ffd6e8" stop-opacity=".6"/><stop offset=".4" stop-color="#ff9cc6" stop-opacity=".22"/><stop offset="1" stop-color="#ff9cc6" stop-opacity="0"/></radialGradient>'
            '<radialGradient id="mond" cx=".4" cy=".35"><stop offset="0" stop-color="#fffbea"/><stop offset="1" stop-color="#e9dfbc"/></radialGradient>'
            '<linearGradient id="dunstverlauf" x1="0" y1="0" x2="1" y2="0" spreadMethod="repeat"><stop offset="0" stop-color="#ffa6cc" stop-opacity="0"/><stop offset=".25" stop-color="#ffa6cc" stop-opacity=".22"/><stop offset=".5" stop-color="#ffa6cc" stop-opacity="0"/><stop offset=".75" stop-color="#ffa6cc" stop-opacity=".18"/><stop offset="1" stop-color="#ffa6cc" stop-opacity="0"/></linearGradient>')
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
