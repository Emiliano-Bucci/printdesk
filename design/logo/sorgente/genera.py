"""Genera gli SVG del logo di PrintDesk (Pronta · Frontale).

Le forme sono scritte a mano qui sotto (coordinate su griglia 1024, 32 e 16).
Il testo dei logotipi diventa tracciato a partire da public/fonts/bricolage-grotesque.woff2
(peso 700, la stessa voce dell'app), così gli
SVG non dipendono dal font installato. "HP" dentro i simboli è un lettering a tratto
arrotondato disegnato qui, non il logo HP.

Uso (serve fonttools + brotli):
    python3 -m venv /tmp/ft && /tmp/ft/bin/pip install fonttools brotli
    /tmp/ft/bin/python design/logo/sorgente/genera.py
"""
from __future__ import annotations

import json
import math
from html import escape
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = Path(__file__).resolve().parent
LOGO = HERE.parent
DESIGN = LOGO.parent

# --- Palette Argilla e pino (.agents/design-context.md, panda.config.ts) -----------
PRUSSIA = "#264E3A"      # testo in chiaro / pino profondo
ZONE_A, ZONE_B, ZONE_C = "#2E5B44", "#264E3A", "#1D3F2E"  # sfumato della zona stampante
PRIMARY = "#2E5B44"
PRIMARY_D = "#5FC08E"    # la spia «pronta»
LIGHT = "#F3EEE6"        # zona chiara
TEXT_D = "#E9E8E0"
SUB = "#5F6158"
SUB_D = "#A3AAA2"
ARGILLA = "#E5DCCF"      # la carta e le righe sul pino
HAIR = "#DCD3C4"
WHITE = "#FFFFFF"

# Il font dei logotipi: lo stesso dell'app (Bricolage Grotesque, peso 700)
FONT = DESIGN.parent / "public" / "fonts" / "bricolage-grotesque.woff2"
LOGO_WEIGHT = 700


# --- Font → tracciati ---------------------------------------------------------
_fonts: dict[int, TTFont] = {}


def font(weight: int) -> TTFont:
    if weight not in _fonts:
        f = TTFont(str(FONT))
        if "fvar" in f:
            axes = {a.axisTag: a for a in f["fvar"].axes}
            loc = {"wght": max(axes["wght"].minValue, min(axes["wght"].maxValue, weight))}
            # Gli altri assi (es. opsz, wdth) restano al loro valore di default
            loc |= {tag: a.defaultValue for tag, a in axes.items() if tag != "wght"}
            f = instancer.instantiateVariableFont(f, loc)
        _fonts[weight] = f
    return _fonts[weight]


def text_path(text: str, x: float, baseline: float, size: float, weight: int = LOGO_WEIGHT,
              tracking: float = -0.035) -> tuple[str, float]:
    """Restituisce (d, larghezza) del testo come un unico tracciato."""
    f = font(weight)
    gs = f.getGlyphSet()
    cmap = f.getBestCmap()
    hmtx = f["hmtx"]
    upm = f["head"].unitsPerEm
    k = size / upm
    pen = SVGPathPen(gs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
    cx = x
    for i, ch in enumerate(text):
        g = cmap[ord(ch)]
        tp = TransformPen(pen, (k, 0, 0, -k, cx, baseline))
        gs[g].draw(tp)
        cx += hmtx[g][0] * k
        if i < len(text) - 1:
            cx += tracking * size
    return pen.getCommands(), cx - x


# --- Forme di base -----------------------------------------------------------
def squircle(cx: float, cy: float, half: float, n: float = 5.0, steps: int = 160) -> str:
    """Superellisse: approssima l'angolo continuo delle icone macOS."""
    pts = []
    for i in range(steps):
        t = 2 * math.pi * i / steps
        c, s = math.cos(t), math.sin(t)
        x = cx + half * math.copysign(abs(c) ** (2 / n), c)
        y = cy + half * math.copysign(abs(s) ** (2 / n), s)
        pts.append(f"{x:.1f} {y:.1f}")
    return "M" + " L".join(pts) + "Z"


def f1(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".")


def hp_letters(cx: float, cy: float, h: float, s: float, color: str) -> str:
    """Lettering 'HP' a tratto arrotondato (disegnato qui, non un font né il logo HP)."""
    wh, pw = 0.6 * h, 0.56 * h
    gap = 0.3 * h + s
    w = wh + gap + pw
    x0, y0 = cx - w / 2, cy - h / 2
    px = x0 + wh + gap
    bh = 0.56 * h
    r = bh / 2
    d = (f"M{f1(x0)} {f1(y0)}V{f1(y0 + h)}M{f1(x0 + wh)} {f1(y0)}V{f1(y0 + h)}"
         f"M{f1(x0)} {f1(y0 + h / 2)}H{f1(x0 + wh)}"
         f"M{f1(px)} {f1(y0 + h)}V{f1(y0)}H{f1(px + pw - r)}"
         f"A{f1(r)} {f1(r)} 0 0 1 {f1(px + pw - r)} {f1(y0 + bh)}H{f1(px)}")
    return (f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{f1(s)}" '
            f'stroke-linecap="round" stroke-linejoin="round"/>')


def rect(x, y, w, h, rx, fill, extra="") -> str:
    return (f'<rect x="{f1(x)}" y="{f1(y)}" width="{f1(w)}" height="{f1(h)}" rx="{f1(rx)}" '
            f'fill="{fill}"{extra}/>')


def line(x1, y1, x2, y2, color, w) -> str:
    return (f'<path d="M{f1(x1)} {f1(y1)}H{f1(x2)}" stroke="{color}" stroke-width="{f1(w)}" '
            f'stroke-linecap="round"/>' if y1 == y2 else
            f'<path d="M{f1(x1)} {f1(y1)}L{f1(x2)} {f1(y2)}" stroke="{color}" '
            f'stroke-width="{f1(w)}" stroke-linecap="round"/>')


def radial(pid: str, cx="0%", cy="0%", r="120%") -> tuple[str, str]:
    """Lo sfumato della zona stampante (radial-gradient del piano)."""
    d = (f'<radialGradient id="{pid}" cx="{cx}" cy="{cy}" r="{r}" gradientUnits="objectBoundingBox">'
         f'<stop offset="0" stop-color="{ZONE_A}"/><stop offset=".55" stop-color="{ZONE_B}"/>'
         f'<stop offset="1" stop-color="{ZONE_C}"/></radialGradient>')
    return d, f"url(#{pid})"


# --- Il disegno: Pronta · Frontale -------------------------------------------
# Ogni funzione riceve (pid, hp) e restituisce (defs, sfondo, contenuto).
# Griglie: "big" 1024 (corpo dell'icona 100..924), "small" 32, "micro" 16.


def hp_pixels(x, y, u, color, rx=0.0) -> str:
    """'HP' a pixel su griglia 7×5 (u = lato del pixel): resta leggibile a 16 px."""
    cells = [(0, 0, 1, 5), (2, 0, 1, 5), (0, 2, 3, 1),               # H
             (4, 0, 1, 5), (4, 0, 3, 1), (6, 0, 1, 3), (4, 2, 3, 1)]  # P
    return "".join(rect(x + cx * u, y + cy * u, w * u, h * u, rx, color) for cx, cy, w, h in cells)


def out_sheet(x, y, w, h, r, fill=WHITE) -> str:
    """Foglio che esce: angoli tondi solo in basso."""
    return (f'<path d="M{f1(x)} {f1(y)}H{f1(x + w)}V{f1(y + h - r)}Q{f1(x + w)} {f1(y + h)} {f1(x + w - r)} {f1(y + h)}'
            f'H{f1(x + r)}Q{f1(x)} {f1(y + h)} {f1(x)} {f1(y + h - r)}Z" fill="{fill}"/>')


def spia(cx, cy, r) -> str:
    """La spia accesa: un punto verde con l'alone argilla."""
    return f'<circle cx="{f1(cx)}" cy="{f1(cy)}" r="{f1(r * 1.7)}" fill="{ARGILLA}"/><circle cx="{f1(cx)}" cy="{f1(cy)}" r="{f1(r)}" fill="{PRIMARY_D}"/>'


def v1_frontale(pid, hp, grid):
    """Pronta · Frontale: «HP» grande sul frontale, spia accesa, foglio che esce."""
    defs, bg = radial(pid + "g")
    if grid == "big":
        c = [rect(362, 206, 300, 200, 28, ARGILLA),
             rect(192, 346, 640, 330, 92, WHITE),
             spia(742, 470, 28),
             out_sheet(342, 606, 340, 222, 36),
             line(412, 700, 612, 700, ARGILLA, 22), line(412, 752, 552, 752, ARGILLA, 22),
             rect(282, 588, 460, 36, 18, PRUSSIA)]
        c += [hp_letters(462, 466, 128, 36, PRIMARY)] if hp else [
            rect(282, 424, 300, 88, 32, PRIMARY), line(332, 468, 452, 468, ARGILLA, 18)]
    elif grid == "small":
        c = [rect(10, 3, 12, 7, 1.5, ARGILLA), rect(3, 8, 26, 15, 4, WHITE),
             f'<circle cx="25" cy="13" r="1.9" fill="{PRIMARY_D}"/>',
             out_sheet(9, 22, 14, 8, 1.5), rect(7, 21, 18, 2, 1, PRUSSIA)]
        c += [hp_pixels(6, 10, 2, PRIMARY, .5)] if hp else [rect(6, 12, 13, 5, 2, PRIMARY)]
    else:
        c = [rect(4, 1, 8, 4, 1, ARGILLA), rect(1, 4, 14, 8, 2, WHITE),
             rect(12, 6, 2, 2, .5, PRIMARY_D), out_sheet(4, 12, 8, 4, .5), rect(3, 11, 10, 1, .5, PRUSSIA)]
        c += [hp_pixels(3, 5, 1, PRIMARY)] if hp else [rect(3, 6, 7, 3, 1, PRIMARY)]
    return defs, bg, "".join(c)


VARIANTI = [
    dict(n="1a", stem="01a-pronta-frontale", slug="pronta-frontale", name="Pronta · Frontale", fn=v1_frontale,
         idea="La stampante di fronte con «HP» grande sul frontale, la spia accesa e il foglio che esce.",
         hp="Sul frontale; a 32 e 16 px diventa un «HP» a pixel, che si legge.",
         senza="Sul frontale torna il display, senza lettere.",
         sub=("below", "for HP"), small_hp=True, scelta=True),
]


# --- Montaggio degli SVG -------------------------------------------------------
def svg_icon(p, hp=True, pid=None, shadow=True) -> str:
    pid = pid or f"p{p['n']}{'h' if hp else 'n'}"
    defs, bg, body = p["fn"](pid, hp, "big")
    sh = ""
    if shadow:
        defs += (f'<filter id="{pid}s" x="-10%" y="-10%" width="120%" height="125%">'
                 f'<feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="{ZONE_C}" flood-opacity=".28"/></filter>')
        sh = f' filter="url(#{pid}s)"'
    sq = squircle(512, 512, 412)
    defs += f'<clipPath id="{pid}c"><path d="{sq}"/></clipPath>'
    stroke = f' stroke="{HAIR}" stroke-width="4"' if bg in (WHITE, LIGHT) else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">'
            f'<title>PrintDesk – {escape(p["name"])}{"" if hp else " (senza HP)"}</title>'
            f'<defs>{defs}</defs><path d="{sq}" fill="{bg}"{stroke}{sh}/>'
            f'<g clip-path="url(#{pid}c)">{body}</g></svg>')


def svg_small(p, grid, hp=True, pid=None) -> str:
    size = 32 if grid == "small" else 16
    pid = pid or f"p{p['n']}{grid[0]}{'h' if hp else 'n'}"
    defs, bg, body = p["fn"](pid, hp, grid)
    sq = squircle(size / 2, size / 2, size / 2 - (0.5 if size == 32 else 0), n=4.6, steps=96)
    stroke = f' stroke="{HAIR}" stroke-width="{1 if size == 32 else .75}"' if bg in (WHITE, LIGHT) else ""
    if stroke:  # bordo interno, per non uscire dalla griglia
        sq = squircle(size / 2, size / 2, size / 2 - (1 if size == 32 else .5), n=4.6, steps=96)
    defs += f'<clipPath id="{pid}c"><path d="{sq}"/></clipPath>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">'
            f'<title>PrintDesk – {escape(p["name"])} ({size} px)</title>'
            f'<defs>{defs}</defs><path d="{sq}" fill="{bg}"{stroke}/>'
            f'<g clip-path="url(#{pid}c)">{body}</g></svg>')


def svg_logotype(p, dark=False, hp=True, pid=None) -> str:
    pid = pid or f"p{p['n']}l{'d' if dark else 'c'}{'h' if hp else 'n'}"
    text_c = TEXT_D if dark else PRUSSIA
    sub_c = SUB_D if dark else SUB
    H = 240
    icon = svg_icon(p, hp=hp, pid=pid + "i", shadow=False)
    inner = icon.split(">", 1)[1].rsplit("</svg>", 1)[0]
    inner = inner.split("</title>", 1)[1]
    parts = [f'<svg x="20" y="20" width="200" height="200" viewBox="100 100 824 824">{inner}</svg>']
    x = 256
    size = 104
    mode, sub = p["sub"]
    if mode == "below" and hp:
        d, w = text_path("PrintDesk", x, 128, size, LOGO_WEIGHT)
        parts.append(f'<path d="{d}" fill="{text_c}"/>')
        d2, w2 = text_path(sub, x + 4, 190, 46, 500, 0.0)
        parts.append(f'<path d="{d2}" fill="{sub_c}"/>')
        width = x + max(w, w2) + 28
    else:
        d, w = text_path("PrintDesk", x, 158, size, LOGO_WEIGHT)
        parts.append(f'<path d="{d}" fill="{text_c}"/>')
        width = x + w + 28
    width = math.ceil(width)
    label = "PrintDesk" + ((" " + sub) if hp else "")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {H}" width="{width}" height="{H}">'
            f'<title>{escape(label)}</title>{"".join(parts)}</svg>')


def stem(p) -> str:
    return p.get("stem") or f"{p['n']:02d}-{p['slug']}"


def files_for(p) -> dict[str, str]:
    s = stem(p)
    extra = {f"{s}-32-senza-hp.svg": svg_small(p, "small", hp=False),
             f"{s}-16-senza-hp.svg": svg_small(p, "micro", hp=False)} if p.get("small_hp") else {}
    return extra | {
        f"{s}-icona.svg": svg_icon(p),
        f"{s}-icona-senza-hp.svg": svg_icon(p, hp=False),
        f"{s}-32.svg": svg_small(p, "small"),
        f"{s}-16.svg": svg_small(p, "micro"),
        f"{s}-logotipo.svg": svg_logotype(p),
        f"{s}-logotipo-scuro.svg": svg_logotype(p, dark=True),
        f"{s}-logotipo-senza-hp.svg": svg_logotype(p, hp=False),
    }


def main() -> None:
    files: dict[str, str] = {}
    for p in VARIANTI:
        files.update(files_for(p))
    for name, svg in files.items():
        (LOGO / name).write_text(svg + "\n", encoding="utf-8")
    print(json.dumps({"files": len(files)}))


if __name__ == "__main__":
    main()
