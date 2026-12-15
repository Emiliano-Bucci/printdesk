"""Genera gli SVG delle proposte di logo di PrintDesk, la pagina di confronto e la board.

Le forme sono scritte a mano qui sotto (coordinate su griglia 1024, 32 e 16).
Il testo dei logotipi diventa tracciato a partire da design/fredoka.woff2, così gli
SVG non dipendono dal font installato. "HP" dentro i simboli è un lettering a tratto
arrotondato disegnato qui, non il logo HP.

Uso (serve fonttools + brotli):
    python3 -m venv /tmp/ft && /tmp/ft/bin/pip install fonttools brotli
    /tmp/ft/bin/python design/logo/sorgente/genera.py
"""
from __future__ import annotations

import json
import math
import re
from html import escape
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = Path(__file__).resolve().parent
LOGO = HERE.parent
DESIGN = LOGO.parent

# --- Palette (docs/PIANO.md, design/Sistema-Colori.dc.html) -----------------
PRUSSIA = "#12305C"      # testo chiaro / blu di Prussia
PRUSSIA_D = "#0D2445"
ZONE_A, ZONE_B, ZONE_C = "#1E4A86", "#12305C", "#0E2749"  # sfumato della zona stampante
PRIMARY = "#1F4F96"
PRIMARY_D = "#2F6CC7"
LIGHT = "#E8F0F9"        # zona chiara
CARD_D = "#172E52"
ZONE_D = "#0F213D"
TEXT_D = "#EAF1FA"
SUB = "#4A6488"
SUB_D = "#A3B7D3"
AZZURRO = "#CFE0F5"      # azzurro su scuro
LINK_D = "#8DB8EE"
BORDER = "#6F87AB"
HAIR = "#CFDDEE"
WHITE = "#FFFFFF"


# --- Font → tracciati ---------------------------------------------------------
_fonts: dict[int, TTFont] = {}


def font(weight: int) -> TTFont:
    if weight not in _fonts:
        f = TTFont(str(DESIGN / "fredoka.woff2"))
        _fonts[weight] = instancer.instantiateVariableFont(f, {"wght": weight})
    return _fonts[weight]


def text_path(text: str, x: float, baseline: float, size: float, weight: int = 600,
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


def text_width(text: str, size: float, weight: int = 600, tracking: float = -0.035) -> float:
    return text_path(text, 0, 0, size, weight, tracking)[1]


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


def p_letter(x0: float, y0: float, h: float, s: float, color: str, pw: float | None = None) -> str:
    pw = pw if pw is not None else 0.56 * h
    bh = 0.56 * h
    r = bh / 2
    d = (f"M{f1(x0)} {f1(y0 + h)}V{f1(y0)}H{f1(x0 + pw - r)}"
         f"A{f1(r)} {f1(r)} 0 0 1 {f1(x0 + pw - r)} {f1(y0 + bh)}H{f1(x0)}")
    return (f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{f1(s)}" '
            f'stroke-linecap="round" stroke-linejoin="round"/>')


def d_letter(x0: float, y0: float, h: float, s: float, color: str, dw: float | None = None) -> str:
    dw = dw if dw is not None else 0.72 * h
    r = h / 2
    ex = x0 + dw - r
    d = (f"M{f1(x0)} {f1(y0)}V{f1(y0 + h)}H{f1(ex)}"
         f"A{f1(r)} {f1(r)} 0 0 0 {f1(ex)} {f1(y0)}Z")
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


def linear(pid: str, a: str, b: str) -> tuple[str, str]:
    d = (f'<linearGradient id="{pid}" x1="0" y1="0" x2="0" y2="1">'
         f'<stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient>')
    return d, f"url(#{pid})"


# --- Le proposte -------------------------------------------------------------
# Ogni funzione riceve (pid, hp) e restituisce (defs, sfondo, contenuto).
# Griglie: "big" 1024 (corpo dell'icona 100..924), "small" 32, "micro" 16.

def drop_path(cx, tip_y, r, cy) -> str:
    """Goccia: punta in alto, cerchio di raggio r centrato in (cx, cy)."""
    k = 0.62
    return (f"M{f1(cx)} {f1(tip_y)}"
            f"C{f1(cx - r * 0.35)} {f1(tip_y + (cy - tip_y) * k * 0.55)} {f1(cx - r)} {f1(cy - r * 0.62)} {f1(cx - r)} {f1(cy)}"
            f"A{f1(r)} {f1(r)} 0 0 0 {f1(cx + r)} {f1(cy)}"
            f"C{f1(cx + r)} {f1(cy - r * 0.62)} {f1(cx + r * 0.35)} {f1(tip_y + (cy - tip_y) * k * 0.55)} {f1(cx)} {f1(tip_y)}Z")


def sheet_dogear(x, y, w, h, rx, fold) -> tuple[str, str]:
    """Foglio con l'angolo in alto a destra piegato: (foglio, piega)."""
    sheet = (f"M{f1(x + rx)} {f1(y)}H{f1(x + w - fold)}L{f1(x + w)} {f1(y + fold)}"
             f"V{f1(y + h - rx)}Q{f1(x + w)} {f1(y + h)} {f1(x + w - rx)} {f1(y + h)}"
             f"H{f1(x + rx)}Q{f1(x)} {f1(y + h)} {f1(x)} {f1(y + h - rx)}"
             f"V{f1(y + rx)}Q{f1(x)} {f1(y)} {f1(x + rx)} {f1(y)}Z")
    fr = fold * 0.16
    flap = (f"M{f1(x + w - fold)} {f1(y)}V{f1(y + fold - fr)}"
            f"Q{f1(x + w - fold)} {f1(y + fold)} {f1(x + w - fold + fr)} {f1(y + fold)}"
            f"H{f1(x + w)}Z")
    return sheet, flap


def p1_pronta(pid, hp, grid):
    """Stampante stilizzata, vista di fronte, con l'etichetta HP sul pannello."""
    defs, bg = radial(pid + "g")
    if grid == "big":
        c = [
            rect(352, 214, 320, 220, 28, AZZURRO),                         # foglio in entrata
            rect(212, 372, 600, 300, 84, WHITE),                           # corpo
            rect(302, 604, 420, 34, 17, PRUSSIA),                          # fessura
            rect(352, 621, 320, 200, 0, WHITE),                            # foglio che esce
            f'<path d="M352 621H672V786Q672 821 637 821H387Q352 821 352 786Z" fill="{WHITE}"/>',
            rect(302, 604, 420, 17, 8.5, PRUSSIA),
            line(402, 690, 622, 690, AZZURRO, 22), line(402, 742, 552, 742, AZZURRO, 22),
            f'<circle cx="716" cy="478" r="30" fill="{PRIMARY}"/>',
        ]
        if hp:
            c += [rect(282, 424, 196, 112, 34, PRIMARY), hp_letters(380, 480, 56, 17, WHITE)]
        else:
            c += [rect(282, 438, 196, 84, 30, PRIMARY), line(322, 480, 400, 480, AZZURRO, 18)]
    elif grid == "small":
        c = [rect(10, 5, 12, 7, 1.5, AZZURRO), rect(4, 11, 24, 12, 4, WHITE),
             rect(8, 19, 16, 2, 1, PRUSSIA),
             f'<path d="M10 20H22V26Q22 27 21 27H11Q10 27 10 26Z" fill="{WHITE}"/>',
             rect(8, 19, 16, 1.2, .6, PRUSSIA),
             rect(7, 13.5, 7, 3.5, 1.5, PRIMARY), f'<circle cx="23" cy="15.25" r="1.75" fill="{PRIMARY}"/>']
    else:
        c = [rect(5, 2, 6, 4, 1, AZZURRO), rect(2, 5, 12, 7, 2, WHITE),
             rect(4, 10, 8, 1, .5, PRUSSIA), rect(5, 11, 6, 3, .5, WHITE),
             rect(4, 7, 3, 2, .5, PRIMARY)]
    return defs, bg, "".join(c)


def p2_uscita(pid, hp, grid):
    """Un foglio esce dalla fessura con 'HP' stampato sopra."""
    defs, bg = linear(pid + "g", PRIMARY_D, PRIMARY)
    if grid == "big":
        c = [f'<path d="M282 330H742V770Q742 830 682 830H342Q282 830 282 770Z" fill="{WHITE}"/>']
        if hp:
            c += [hp_letters(512, 540, 190, 46, PRIMARY),
                  line(362, 700, 662, 700, AZZURRO, 26), line(362, 754, 562, 754, AZZURRO, 26)]
        else:
            c += [line(362, 470, 582, 470, PRIMARY, 40), line(362, 560, 662, 560, AZZURRO, 26),
                  line(362, 630, 662, 630, AZZURRO, 26), line(362, 700, 562, 700, AZZURRO, 26)]
        c += [rect(192, 268, 640, 92, 46, PRUSSIA),
              line(150, 470, 210, 470, AZZURRO, 22), line(130, 540, 210, 540, AZZURRO, 22),
              line(814, 470, 874, 470, AZZURRO, 22), line(814, 540, 894, 540, AZZURRO, 22)]
    elif grid == "small":
        c = [f'<path d="M7 9H25V26Q25 28 23 28H9Q7 28 7 26Z" fill="{WHITE}"/>']
        c += [hp_letters(16, 17.5, 7, 2.1, PRIMARY)] if hp else [
            line(10, 14, 18, 14, PRIMARY, 2.2), line(10, 19, 22, 19, AZZURRO, 1.6), line(10, 23, 20, 23, AZZURRO, 1.6)]
        c += [rect(3, 6, 26, 5, 2.5, PRUSSIA)]
    else:
        c = [rect(3, 4, 10, 11, 1.5, WHITE), line(5.5, 8, 10.5, 8, PRIMARY, 1.5),
             line(5.5, 11.5, 9.5, 11.5, AZZURRO, 1.2), rect(1, 3, 14, 3, 1.5, PRUSSIA)]
    return defs, bg, "".join(c)


def p3_scrivania(pid, hp, grid):
    """La 'Desk' del nome: una scrivania con sopra la stampante. HP solo nel logotipo."""
    defs, bg = "", LIGHT
    if grid == "big":
        c = [
            rect(366, 300, 212, 150, 20, WHITE, f' stroke="{PRUSSIA}" stroke-width="22"'),
            line(410, 352, 534, 352, AZZURRO, 18),
            rect(290, 404, 364, 168, 48, PRIMARY),
            rect(346, 512, 252, 24, 12, PRUSSIA),
            f'<circle cx="604" cy="460" r="18" fill="{AZZURRO}"/>',
            rect(704, 470, 92, 102, 22, BORDER),                           # tazza
            f'<path d="M796 496h12a26 26 0 0 1 0 52h-12" fill="none" stroke="{BORDER}" stroke-width="18"/>',
            rect(170, 572, 684, 62, 31, PRUSSIA),                          # piano
            rect(230, 600, 56, 236, 28, PRUSSIA),                          # gamba
            rect(574, 600, 220, 236, 40, PRUSSIA),                         # cassettiera
            line(634, 680, 734, 680, AZZURRO, 22), line(634, 766, 734, 766, AZZURRO, 22),
        ]
    elif grid == "small":
        c = [rect(11, 5, 8, 6, 1.5, WHITE, f' stroke="{PRUSSIA}" stroke-width="1.6"'),
             rect(8, 9, 14, 8, 2.5, PRIMARY), rect(10.5, 13.5, 9, 1.5, .75, PRUSSIA),
             rect(3, 17, 26, 3, 1.5, PRUSSIA), rect(6, 19, 2.5, 9, 1.25, PRUSSIA),
             rect(19, 19, 8, 9, 2, PRUSSIA), line(21, 23.5, 25, 23.5, AZZURRO, 1.4)]
    else:
        c = [rect(4, 4, 7, 5, 1.5, PRIMARY), rect(5, 7, 5, 1, .5, PRUSSIA),
             rect(1, 9, 14, 2, 1, PRUSSIA), rect(3, 10, 1.5, 4, .75, PRUSSIA), rect(9, 10, 4, 4, 1, PRUSSIA)]
    return defs, bg, "".join(c)


def p4_monogramma(pid, hp, grid):
    """Monogramma PD arrotondato; HP è un badge come una notifica."""
    defs, bg = "", WHITE
    if grid == "big":
        h, s = 330, 86
        x0, y0 = 252, 330
        c = [p_letter(x0, y0, h, s, PRIMARY, pw=0.56 * h),
             d_letter(x0 + 0.56 * h + s + 0.2 * h, y0, h, s, PRUSSIA, dw=0.72 * h)]
        if hp:
            c += [rect(588, 664, 260, 150, 75, PRIMARY, f' stroke="{WHITE}" stroke-width="22"'),
                  hp_letters(718, 739, 66, 20, WHITE)]
        if not hp:
            c = [f'<g transform="translate(36 30)">{"".join(c)}</g>']
    elif grid == "small":
        c = [p_letter(6, 8, 15, 3.6, PRIMARY), d_letter(17, 8, 15, 3.6, PRUSSIA, dw=10.4)]
        if hp:
            c = [f'<g transform="translate(-1 -2)">{"".join(c)}</g>',
                 rect(17.5, 19.5, 12, 9, 4.5, PRIMARY, f' stroke="{WHITE}" stroke-width="1.6"')]
    else:
        c = [p_letter(3, 4, 8, 2, PRIMARY, pw=4.6), d_letter(9, 4, 8, 2, PRUSSIA, dw=4.8)]
    return defs, bg, "".join(c)


def p5_orecchia(pid, hp, grid):
    """Foglio con l'orecchia e una P grande. HP nel logotipo."""
    defs, bg = radial(pid + "g")
    if grid == "big":
        sheet, flap = sheet_dogear(262, 196, 500, 632, 52, 190)
        c = [f'<path d="{sheet}" fill="{WHITE}"/>', f'<path d="{flap}" fill="{LINK_D}"/>',
             p_letter(392, 356, 340, 92, PRIMARY, pw=0.62 * 340)]
    elif grid == "small":
        sheet, flap = sheet_dogear(6.5, 3.5, 19, 25, 2.5, 7.5)
        c = [f'<path d="{sheet}" fill="{WHITE}"/>', f'<path d="{flap}" fill="{LINK_D}"/>',
             p_letter(11.5, 10, 13, 3.6, PRIMARY, pw=8.4)]
    else:
        sheet, flap = sheet_dogear(3, 1.5, 10, 13, 1.5, 4)
        c = [f'<path d="{sheet}" fill="{WHITE}"/>', f'<path d="{flap}" fill="{LINK_D}"/>',
             p_letter(6, 5.5, 6.5, 2, PRIMARY, pw=4.4)]
    return defs, bg, "".join(c)


def p6_goccia(pid, hp, grid):
    """Goccia d'inchiostro (cartucce 302) con 'HP' dentro."""
    defs, bg = linear(pid + "g", ZONE_A, ZONE_C)
    if grid == "big":
        c = [f'<path d="{drop_path(492, 170, 250, 586)}" fill="{WHITE}"/>',
             f'<path d="{drop_path(764, 236, 62, 352)}" fill="{LINK_D}"/>',
             f'<path d="M290 642A210 210 0 0 0 372 758" fill="none" stroke="{AZZURRO}" stroke-width="30" stroke-linecap="round"/>']
        if hp:
            c += [hp_letters(498, 608, 140, 38, PRIMARY)]
    elif grid == "small":
        c = [f'<path d="{drop_path(15, 3, 10.5, 18.5)}" fill="{WHITE}"/>',
             f'<path d="{drop_path(26, 5, 2.6, 10)}" fill="{LINK_D}"/>']
        c += [hp_letters(15.3, 19.6, 6.4, 2, PRIMARY)] if hp else [
            f'<path d="M8.5 19a7 7 0 0 0 3.8 6" fill="none" stroke="{AZZURRO}" stroke-width="1.8" stroke-linecap="round"/>']
    else:
        c = [f'<path d="{drop_path(8, 1.5, 5.5, 9.5)}" fill="{WHITE}"/>',
             f'<path d="M4.6 9.8a3.6 3.6 0 0 0 2 3.1" fill="none" stroke="{AZZURRO}" stroke-width="1.2" stroke-linecap="round"/>']
    return defs, bg, "".join(c)


def p7_scansione(pid, hp, grid):
    """Angoli di scansione e la barra di luce che legge il foglio; badge HP."""
    defs, bg = radial(pid + "g")
    br = LINK_D
    if grid == "big":
        a, b, L, s = 212, 812, 150, 54
        corners = (f"M{a} {a + L}V{a + 40}Q{a} {a} {a + 40} {a}H{a + L}"
                   f"M{b - L} {a}H{b - 40}Q{b} {a} {b} {a + 40}V{a + L}"
                   f"M{b} {b - L}V{b - 40}Q{b} {b} {b - 40} {b}H{b - L}"
                   f"M{a + L} {b}H{a + 40}Q{a} {b} {a} {b - 40}V{b - L}")
        c = [f'<path d="{corners}" fill="none" stroke="{br}" stroke-width="{s}" stroke-linecap="round" stroke-linejoin="round"/>',
             rect(352, 300, 320, 424, 34, WHITE),
             line(412, 380, 612, 380, PRIMARY, 26), line(412, 440, 562, 440, PRIMARY, 26),
             line(412, 590, 612, 590, AZZURRO, 26), line(412, 650, 532, 650, AZZURRO, 26),
             rect(262, 496, 500, 36, 18, br),
             ]
        if hp:
            c += [rect(640, 692, 232, 138, 69, PRIMARY_D, f' stroke="{ZONE_C}" stroke-width="22"'),
                  hp_letters(756, 761, 60, 19, WHITE)]
    elif grid == "small":
        a, b, L = 4.5, 27.5, 6
        corners = (f"M{a} {a + L}V{a + 1.5}Q{a} {a} {a + 1.5} {a}H{a + L}"
                   f"M{b - L} {a}H{b - 1.5}Q{b} {a} {b} {a + 1.5}V{a + L}"
                   f"M{b} {b - L}V{b - 1.5}Q{b} {b} {b - 1.5} {b}H{b - L}"
                   f"M{a + L} {b}H{a + 1.5}Q{a} {b} {a} {b - 1.5}V{b - L}")
        c = [f'<path d="{corners}" fill="none" stroke="{br}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
             rect(10, 8, 12, 16, 1.6, WHITE), line(12.5, 11.5, 19.5, 11.5, PRIMARY, 1.6),
             rect(6.5, 15, 19, 2, 1, br)]
    else:
        a, b, L = 1.5, 14.5, 3.5
        corners = (f"M{a} {a + L}V{a}H{a + L}M{b - L} {a}H{b}V{a + L}"
                   f"M{b} {b - L}V{b}H{b - L}M{a + L} {b}H{a}V{b - L}")
        c = [f'<path d="{corners}" fill="none" stroke="{br}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
             rect(5, 4, 6, 8, 1, WHITE), rect(3, 7.5, 10, 1.4, .7, br)]
    return defs, bg, "".join(c)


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
    """La spia accesa: un punto blu con l'alone azzurro."""
    return f'<circle cx="{f1(cx)}" cy="{f1(cy)}" r="{f1(r * 1.7)}" fill="{AZZURRO}"/><circle cx="{f1(cx)}" cy="{f1(cy)}" r="{f1(r)}" fill="{PRIMARY_D}"/>'


def v1_frontale(pid, hp, grid):
    """Pronta · Frontale: «HP» grande sul frontale, spia accesa, foglio che esce."""
    defs, bg = radial(pid + "g")
    if grid == "big":
        c = [rect(362, 206, 300, 200, 28, AZZURRO),
             rect(192, 346, 640, 330, 92, WHITE),
             spia(742, 470, 28),
             out_sheet(342, 606, 340, 222, 36),
             line(412, 700, 612, 700, AZZURRO, 22), line(412, 752, 552, 752, AZZURRO, 22),
             rect(282, 588, 460, 36, 18, PRUSSIA)]
        c += [hp_letters(462, 466, 128, 36, PRIMARY)] if hp else [
            rect(282, 424, 300, 88, 32, PRIMARY), line(332, 468, 452, 468, AZZURRO, 18)]
    elif grid == "small":
        c = [rect(10, 3, 12, 7, 1.5, AZZURRO), rect(3, 8, 26, 15, 4, WHITE),
             f'<circle cx="25" cy="13" r="1.9" fill="{PRIMARY_D}"/>',
             out_sheet(9, 22, 14, 8, 1.5), rect(7, 21, 18, 2, 1, PRUSSIA)]
        c += [hp_pixels(6, 10, 2, PRIMARY, .5)] if hp else [rect(6, 12, 13, 5, 2, PRIMARY)]
    else:
        c = [rect(4, 1, 8, 4, 1, AZZURRO), rect(1, 4, 14, 8, 2, WHITE),
             rect(12, 6, 2, 2, .5, PRIMARY_D), out_sheet(4, 12, 8, 4, .5), rect(3, 11, 10, 1, .5, PRUSSIA)]
        c += [hp_pixels(3, 5, 1, PRIMARY)] if hp else [rect(3, 6, 7, 3, 1, PRIMARY)]
    return defs, bg, "".join(c)


def v2_foglio(pid, hp, grid):
    """Pronta · Foglio: stampante bassa e larga, foglio alto con «HP» stampato."""
    defs, bg = radial(pid + "g")
    if grid == "big":
        c = [rect(172, 236, 680, 240, 80, WHITE), spia(732, 320, 26),
             line(292, 320, 412, 320, AZZURRO, 22),
             out_sheet(302, 432, 420, 420, 40)]
        c += [hp_letters(512, 600, 170, 44, PRIMARY), line(382, 752, 642, 752, AZZURRO, 24)] if hp else [
            line(382, 540, 562, 540, PRIMARY, 36), line(382, 620, 642, 620, AZZURRO, 24),
            line(382, 680, 642, 680, AZZURRO, 24), line(382, 740, 542, 740, AZZURRO, 24)]
        c += [rect(252, 412, 520, 40, 20, PRUSSIA)]
    elif grid == "small":
        c = [rect(3, 5, 26, 10, 3.5, WHITE), f'<circle cx="24.5" cy="9" r="1.6" fill="{PRIMARY_D}"/>',
             out_sheet(8, 13, 16, 17, 2)]
        c += [hp_pixels(9, 16, 2, PRIMARY, .5)] if hp else [
            rect(10.5, 16.5, 8, 2, 1, PRIMARY), rect(10.5, 21, 11, 1.6, .8, AZZURRO), rect(10.5, 25, 9, 1.6, .8, AZZURRO)]
        c += [rect(6, 12, 20, 2, 1, PRUSSIA)]
    else:
        c = [rect(1, 2, 14, 5, 2, WHITE), out_sheet(3, 7, 10, 9, 1)]
        c += [hp_pixels(4, 9, 1, PRIMARY)] if hp else [rect(5, 9, 5, 1.5, .5, PRIMARY), rect(5, 12, 6, 1, .5, AZZURRO)]
        c += [rect(2, 6, 12, 1.5, .5, PRUSSIA)]
    return defs, bg, "".join(c)


def v3_sorriso(pid, hp, grid):
    """Pronta · Sorriso: due spie come occhi e un sorriso; «HP» sul foglio in entrata."""
    defs, bg = radial(pid + "g")
    if grid == "big":
        c = [rect(342, 168, 340, 250, 32, AZZURRO)]
        if hp:
            c += [hp_letters(512, 262, 96, 28, PRIMARY)]
        c += [rect(212, 350, 600, 330, 130, WHITE),
              f'<circle cx="438" cy="478" r="30" fill="{PRUSSIA}"/><circle cx="586" cy="478" r="30" fill="{PRUSSIA}"/>',
              f'<path d="M462 548Q512 584 562 548" fill="none" stroke="{PRUSSIA}" stroke-width="22" stroke-linecap="round"/>',
              f'<circle cx="372" cy="540" r="22" fill="{AZZURRO}"/><circle cx="652" cy="540" r="22" fill="{AZZURRO}"/>',
              out_sheet(352, 628, 320, 200, 32),
              line(412, 712, 612, 712, AZZURRO, 22), line(412, 762, 542, 762, AZZURRO, 22),
              rect(292, 612, 440, 34, 17, PRUSSIA)]
    elif grid == "small":
        c = [rect(9, 2, 14, 9, 1.5, AZZURRO)]
        if hp:
            c += [hp_pixels(12.5, 3.5, 1, PRIMARY)]
        c += [rect(4, 9, 24, 13, 5.5, WHITE),
              f'<circle cx="12.5" cy="14" r="1.7" fill="{PRUSSIA}"/><circle cx="19.5" cy="14" r="1.7" fill="{PRUSSIA}"/>',
              f'<path d="M14 17.4Q16 19 18 17.4" fill="none" stroke="{PRUSSIA}" stroke-width="1.4" stroke-linecap="round"/>',
              out_sheet(10, 21, 12, 9, 1.5), rect(8, 20, 16, 2, 1, PRUSSIA)]
    else:
        c = [rect(4, 1, 8, 4, 1, AZZURRO), rect(1.5, 4, 13, 8, 3, WHITE),
             rect(5, 6, 2, 2, .6, PRUSSIA), rect(9, 6, 2, 2, .6, PRUSSIA),
             rect(6, 9, 4, 1, .3, PRUSSIA),
             out_sheet(4, 12, 8, 4, .5), rect(3, 11.2, 10, 1, .5, PRUSSIA)]
    return defs, bg, "".join(c)


def v4_coperchio(pid, hp, grid):
    """Pronta · Coperchio: multifunzione con il coperchio dello scanner socchiuso."""
    defs, bg = radial(pid + "g")
    if grid == "big":
        c = [rect(192, 372, 640, 310, 84, WHITE),
             rect(252, 372, 520, 22, 11, LINK_D),                                    # vetro acceso
             f'<g transform="rotate(-8 222 356)">{rect(192, 300, 640, 60, 30, AZZURRO)}</g>',
             spia(742, 486, 26),
             out_sheet(342, 610, 340, 218, 36),
             line(412, 702, 612, 702, AZZURRO, 22), line(412, 754, 552, 754, AZZURRO, 22),
             rect(282, 592, 460, 36, 18, PRUSSIA)]
        c += [hp_letters(462, 492, 112, 32, PRIMARY)] if hp else [
            rect(282, 452, 300, 80, 30, PRIMARY), line(332, 492, 452, 492, AZZURRO, 18)]
    elif grid == "small":
        c = [rect(3, 9, 26, 15, 4, WHITE), rect(6, 9, 20, 1.5, .75, LINK_D),
             f'<g transform="rotate(-7 4 7.5)">{rect(3, 5, 26, 3, 1.5, AZZURRO)}</g>',
             f'<circle cx="25" cy="14" r="1.9" fill="{PRIMARY_D}"/>',
             out_sheet(9, 23, 14, 7.5, 1.5), rect(7, 22, 18, 2, 1, PRUSSIA)]
        c += [hp_pixels(6, 11, 2, PRIMARY, .5)] if hp else [rect(6, 13, 13, 5, 2, PRIMARY)]
    else:
        c = [rect(1, 2, 14, 2, 1, AZZURRO), rect(1, 5, 14, 7, 2, WHITE),
             out_sheet(4, 12, 8, 4, .5), rect(3, 11, 10, 1, .5, PRUSSIA)]
        c += [hp_pixels(3, 6, 1, PRIMARY)] if hp else [rect(3, 7, 7, 2, .8, PRIMARY)]
        c += [rect(12, 7, 2, 2, .5, PRIMARY_D)]
    return defs, bg, "".join(c)


VARIANTI = [
    dict(n="1a", stem="01a-pronta-frontale", slug="pronta-frontale", name="Pronta · Frontale", fn=v1_frontale,
         idea="La stampante di fronte con «HP» grande sul frontale, la spia accesa e il foglio che esce.",
         hp="Sul frontale; a 32 e 16 px diventa un «HP» a pixel, che si legge.",
         senza="Sul frontale torna il display, senza lettere.",
         sub=("below", "for HP"), small_hp=True, scelta=True),
    dict(n="1b", stem="01b-pronta-foglio", slug="pronta-foglio", name="Pronta · Foglio", fn=v2_foglio,
         idea="Stampante bassa e larga, il foglio che esce è alto e porta «HP» stampato.",
         hp="Sul foglio che esce; a pixel anche a 32 e 16 px.",
         senza="Sul foglio restano le righe di testo.",
         sub=("below", "for HP"), small_hp=True),
    dict(n="1c", stem="01c-pronta-sorriso", slug="pronta-sorriso", name="Pronta · Sorriso", fn=v3_sorriso,
         idea="La più amichevole: due spie come occhi, un sorriso e le guance azzurre.",
         hp="Sul foglio in entrata, in alto; a 16 px sparisce.",
         senza="Il foglio in entrata resta bianco.",
         sub=("below", "for HP"), small_hp=True),
    dict(n="1d", stem="01d-pronta-coperchio", slug="pronta-coperchio", name="Pronta · Coperchio", fn=v4_coperchio,
         idea="La multifunzione di casa: coperchio dello scanner socchiuso con il vetro acceso, «HP» sul frontale.",
         hp="Sul frontale; a 32 e 16 px è un «HP» a pixel.",
         senza="Sul frontale torna il display, senza lettere.",
         sub=("below", "for HP"), small_hp=True),
]


PROPOSTE = [
    dict(n=1, slug="pronta", name="Pronta", fn=p1_pronta,
         idea="La stampante di casa, disegnata di fronte, con il foglio che esce e la spia accesa.",
         hp="Badge: etichetta «HP» sul pannello della stampante.",
         senza="Il pannello diventa un piccolo display senza lettere.",
         sub=("below", "for HP")),
    dict(n=2, slug="uscita", name="Uscita", fn=p2_uscita,
         idea="Un foglio esce dalla fessura: è la stampa, appena fatta.",
         hp="Dentro il simbolo: «HP» è stampato sul foglio.",
         senza="Sul foglio restano le righe di testo.",
         sub=("below", "for HP")),
    dict(n=3, slug="scrivania", name="Scrivania", fn=p3_scrivania,
         idea="La «Desk» del nome: una scrivania con la stampante sopra e una tazza.",
         hp="Solo nel logotipo: «PrintDesk · HP».",
         senza="Il simbolo è già senza HP: basta togliere «· HP».",
         sub=("inline", "· HP")),
    dict(n=4, slug="monogramma", name="Monogramma PD", fn=p4_monogramma,
         idea="Le iniziali P e D, tonde come il Fredoka, in due blu.",
         hp="Badge: una pastiglia «HP» in basso a destra, come una notifica.",
         senza="Si toglie il badge e il monogramma si ricentra.",
         sub=("badge", "HP")),
    dict(n=5, slug="orecchia", name="Orecchia", fn=p5_orecchia,
         idea="Un foglio con l’angolo piegato e una P grande: il documento, semplice.",
         hp="Solo nel logotipo: «PrintDesk for HP».",
         senza="Il simbolo è già senza HP: si toglie «for HP».",
         sub=("inline", "for HP")),
    dict(n=6, slug="goccia", name="Goccia", fn=p6_goccia,
         idea="Una goccia d’inchiostro con una più piccola: richiama le cartucce 302.",
         hp="Dentro il simbolo: «HP» è scritto nella goccia.",
         senza="La goccia resta vuota, con il suo riflesso.",
         sub=("below", "for HP")),
    dict(n=7, slug="scansione", name="Scansione", fn=p7_scansione,
         idea="Gli angoli del mirino e la barra di luce che legge il foglio: l’app scansiona anche.",
         hp="Badge: pastiglia «HP» sull’angolo del mirino.",
         senza="Senza badge, l’angolo del mirino resta libero.",
         sub=("inline", "· HP")),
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
    acc_c = LINK_D if dark else PRIMARY
    H = 240
    icon = svg_icon(p, hp=True if p["sub"][0] not in ("badge",) else hp, pid=pid + "i", shadow=False)
    # icona senza HP dentro il simbolo quando hp=False (badge/simbolo)
    if not hp:
        icon = svg_icon(p, hp=False, pid=pid + "i", shadow=False)
    inner = icon.split(">", 1)[1].rsplit("</svg>", 1)[0]
    inner = inner.split("</title>", 1)[1]
    parts = [f'<svg x="20" y="20" width="200" height="200" viewBox="100 100 824 824">{inner}</svg>']
    x = 256
    size = 104
    mode, sub = p["sub"]
    d, w = text_path("PrintDesk", x, 0, size, 600)
    if mode == "below" and hp:
        base = 128
        d, w = text_path("PrintDesk", x, base, size, 600)
        parts.append(f'<path d="{d}" fill="{text_c}"/>')
        d2, w2 = text_path(sub, x + 4, 190, 46, 500, 0.0)
        parts.append(f'<path d="{d2}" fill="{sub_c}"/>')
        width = x + max(w, w2) + 28
    elif mode == "inline" and hp:
        base = 158
        d, w = text_path("PrintDesk", x, base, size, 600)
        parts.append(f'<path d="{d}" fill="{text_c}"/>')
        gap = 26 if sub.startswith("·") else 30
        col = acc_c if sub.startswith("·") else sub_c
        d2, w2 = text_path(sub, x + w + gap, base, size * (0.86 if sub.startswith("·") else 0.62), 500, 0.0)
        parts.append(f'<path d="{d2}" fill="{col}"/>')
        width = x + w + gap + w2 + 28
    elif mode == "badge" and hp:
        base = 158
        d, w = text_path("PrintDesk", x, base, size, 600)
        parts.append(f'<path d="{d}" fill="{text_c}"/>')
        bx = x + w + 28
        dh, wh = text_path("HP", 0, 0, 46, 600, 0.02)
        bw = wh + 44
        parts.append(rect(bx, 90, bw, 70, 35, PRIMARY_D if dark else PRIMARY))
        dh, wh = text_path("HP", bx + 22, 142, 46, 600, 0.02)
        parts.append(f'<path d="{dh}" fill="{WHITE}"/>')
        width = bx + bw + 28
    else:
        base = 158
        d, w = text_path("PrintDesk", x, base, size, 600)
        parts.append(f'<path d="{d}" fill="{text_c}"/>')
        width = x + w + 28
    width = math.ceil(width)
    label = "PrintDesk" + ((" " + sub) if hp and mode != "badge" else (" HP" if hp else ""))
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


# --- Pagina di confronto e board ------------------------------------------------
PAGE_CSS = """
@font-face{font-family:"Fredoka";src:url("FONT") format("woff2");font-weight:300 700}
*{box-sizing:border-box}
body{margin:0;font-family:"Fredoka",system-ui,sans-serif;color:#12305C;background:#E8F0F9}
header{background:radial-gradient(120% 80% at 0% 0%,#1E4A86 0%,#12305C 55%,#0E2749 100%);color:#EEF3FA;padding:36px 40px 30px}
header h1{margin:0 0 6px;font-weight:600;letter-spacing:-.035em;font-size:34px}
header p{margin:0;color:#CFE0F5;max-width:820px;line-height:1.45}
main{padding:28px 40px 60px;display:grid;gap:22px}
.card{background:#fff;border-radius:22px;padding:22px 24px;display:grid;grid-template-columns:200px 1fr;gap:26px;align-items:start}
.big{width:200px;height:200px;display:block}
h2{margin:0;font-weight:600;letter-spacing:-.035em;font-size:24px}
h2 small{font-size:14px;font-weight:500;color:#4A6488;letter-spacing:0;margin-left:8px}
.idea{margin:4px 0 10px;line-height:1.4}
.meta{margin:0 0 14px;display:grid;gap:3px;font-size:14px;color:#4A6488}
.meta b{color:#12305C;font-weight:600}
.strips{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.strip{border-radius:16px;padding:14px 16px;display:flex;align-items:flex-end;gap:18px;flex-wrap:wrap}
.strip.l{background:#E8F0F9}.strip.d{background:#0F213D;color:#A3B7D3}
.sz{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;color:#4A6488}
.strip.d .sz{color:#A3B7D3}
.px{image-rendering:pixelated;width:64px;height:64px;border-radius:6px;outline:1px dashed rgba(111,135,171,.6);outline-offset:2px}
.logos{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}
.logos div{border-radius:16px;padding:16px;display:flex;align-items:center}
.logos .l{background:#fff;box-shadow:inset 0 0 0 1px #CFDDEE}.logos .d{background:#0F213D}
.logos img{height:64px;max-width:100%}
.nohp{display:flex;gap:14px;align-items:center;margin-top:12px;font-size:14px;color:#4A6488}
.nohp img.lt{height:40px}
.note{background:#fff;border-radius:22px;padding:18px 24px;line-height:1.5}
.note h2{font-size:20px;margin-bottom:4px}
.scelta{display:inline-block;vertical-align:4px;margin-left:10px;padding:3px 12px;border-radius:999px;background:#1F4F96;color:#fff;font-size:14px;font-weight:600;letter-spacing:0}
.card.on{box-shadow:0 0 0 3px #1F4F96}
"""


def page_html(img, items, inline=False) -> str:
    """img(nome_file, size) → markup dell'immagine (file o SVG inline)."""
    cards = []
    for p in items:
        s = stem(p)

        def sizes(prefix):
            out = []
            for name, sz in ((f"{s}-icona.svg", 64), (f"{s}-32.svg", 32), (f"{s}-16.svg", 16)):
                out.append(f'<span class="sz">{img(name, sz)}{sz} px</span>')
            out.append(f'<span class="sz"><canvas class="px" width="16" height="16" data-src="{s}-16.svg"></canvas>16 px ×4</span>'
                       if not inline else "")
            return "".join(out)

        def nohp_small(s):
            return (f'<span class="sz">{img(f"{s}-32-senza-hp.svg", 32)}</span><span class="sz">{img(f"{s}-16-senza-hp.svg", 16)}</span>'
                    + ("" if inline else '<span class="sz"><canvas class="px" width="16" height="16"></canvas></span>'))
        cards.append(f"""
<section class="card{' on' if p.get('scelta') else ''}" id="{p['slug']}">
  <div>{img(f"{s}-icona.svg", 200, cls="big")}</div>
  <div>
    <h2>{p['n']}. {escape(p['name'])}{'<span class="scelta">Scelta</span>' if p.get('scelta') else ''}<small>{escape(stem(p))}</small></h2>
    <p class="idea">{escape(p['idea'])}</p>
    <p class="meta"><span><b>HP:</b> {escape(p['hp'])}</span><span><b>Senza HP:</b> {escape(p['senza'])}</span></p>
    <div class="strips"><div class="strip l">{sizes('l')}</div><div class="strip d">{sizes('d')}</div></div>
    <div class="logos"><div class="l">{img(f"{s}-logotipo.svg", 64, h=True)}</div><div class="d">{img(f"{s}-logotipo-scuro.svg", 64, h=True)}</div></div>
    <div class="nohp"><b style="color:#12305C;font-weight:600">Senza HP</b>{img(f"{s}-icona-senza-hp.svg", 48)}{nohp_small(s) if p.get("small_hp") else ""}{img(f"{s}-logotipo-senza-hp.svg", 40, h=True, cls="lt")}</div>
  </div>
</section>""")
    return "".join(cards)


NOTE = ("«HP» è scritto con un lettering a tratto tondo disegnato per PrintDesk, o con il Fredoka dell’app, "
        "mai con il logo HP. Per gli store (tappe 6/7) ogni proposta ha la sua versione senza HP, "
        "e «for HP» va verificato con le regole dei marchi prima della pubblicazione. "
        "La piccola a 32 px e la micro a 16 px sono disegnate apposta, su griglia intera.")


CONSIGLIATA = "01a-pronta-frontale"
NOTE_VARIANTI = ("Quattro sviluppi della proposta 1, scelta dall’utente. Cambiano proporzioni, altezza del foglio, "
                 "dove sta «HP» ed espressione. A 32 e 16 px «HP» è disegnato a pixel su una griglia 7×5, "
                 "così si legge anche nei veri 16 pixel (riquadro tratteggiato). "
                 "Scelta dall’utente: Pronta · Frontale, già installata in src-tauri/icons; il set finale è in design/logo/export/.")
H_SEZ = '<h2 class="sez">{}</h2>'
SEZ_CSS = ".sez{font-size:28px;margin:10px 0 -6px}"


def build_index() -> str:
    def img(name, sz, h=False, cls=""):
        dim = f'height="{sz}"' if h else f'width="{sz}" height="{sz}"'
        c = f' class="{cls}"' if cls else ""
        return f'<img src="{name}" {dim} alt=""{c}>'
    css = PAGE_CSS.replace("FONT", "../fredoka.woff2") + SEZ_CSS
    js = """
// disegna i veri 16 pixel dell'immagine accanto (la stessa già caricata nella pagina)
document.querySelectorAll('canvas.px').forEach(cv=>{const i=cv.parentElement.previousElementSibling.querySelector('img');const draw=()=>{const c=cv.getContext('2d');c.clearRect(0,0,16,16);c.drawImage(i,0,0,16,16)};i.complete?draw():i.addEventListener('load',draw)});
"""
    return f"""<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PrintDesk – proposte di logo</title><style>{css}</style></head>
<body><header><h1>PrintDesk – proposte di logo</h1>
<p>In cima le varianti di Pronta, la proposta scelta; sotto le sette direzioni di partenza. Ognuna ha l’icona macOS 1024, la versione piccola (32 px e 16 px, disegnate a parte) e il logotipo, su fondo chiaro e scuro. Il riquadro tratteggiato mostra i veri 16 pixel, ingranditi quattro volte.</p></header>
<main>{H_SEZ.format("Pronta: varianti")}<div class="note">{escape(NOTE_VARIANTI)}</div>{page_html(img, VARIANTI)}
{H_SEZ.format("Le sette proposte di partenza")}<div class="note"><h2>Il marchio HP</h2>{escape(NOTE)}</div>{page_html(img, PROPOSTE)}</main>
<script>{js}</script></body></html>
"""


def build_board(files: dict[str, str], items, title: str, intro: str, note_html: str, row_h: int) -> tuple[str, int]:
    """Board per la tela di Claude Design, SVG inline."""
    def img(name, sz, h=False, cls=""):
        svg = files[name]
        # rende unici gli id quando lo stesso file compare più volte
        img.k = getattr(img, "k", 0) + 1
        svg = svg.replace('id="', f'id="b{img.k}').replace("url(#", f"url(#b{img.k}")
        if h:
            vb = svg.split('viewBox="0 0 ', 1)[1].split('"', 1)[0].split()
            w = round(float(vb[0]) * sz / float(vb[1]))
            dims = f'width="{w}" height="{sz}"'
        else:
            dims = f'width="{sz}" height="{sz}"'
        svg = re.sub(r' width="[^"]*" height="[^"]*"', " " + dims, svg, count=1)
        c = f' class="{cls}"' if cls else ""
        return svg.replace("<svg ", f"<svg{c} ", 1)
    css = PAGE_CSS.split("\n", 2)[2]  # senza @font-face: la board carica Fredoka da Google Fonts
    css += "main{grid-template-columns:1fr 1fr}.note{grid-column:1/-1}.card{grid-template-columns:160px 1fr}.big{width:160px;height:160px}"
    W = 1960
    rows = (len(items) + 1) // 2
    H = 300 + rows * row_h  # misurata nel browser: intestazione e nota ~300, più le righe di schede
    body = f"""<div style="width:{W}px;min-height:{H}px;background:#E8F0F9">
<header><h1>{escape(title)}</h1>
<p>{escape(intro)}</p></header>
<main><div class="note">{note_html}</div>{page_html(img, items, inline=True)}</main></div>"""
    html = f"""<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<title>{escape(title)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Fredoka:wght@400;500;600&amp;display=swap" rel="stylesheet">
<style>{css}</style>
</helmet>
{body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{W},"height":{H}}}}}'>
class Component extends DCLogic {{
  renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
"""
    return html, H


def main() -> None:
    files: dict[str, str] = {}
    for p in VARIANTI + PROPOSTE:
        files.update(files_for(p))
    for name, svg in files.items():
        (LOGO / name).write_text(svg + "\n", encoding="utf-8")
    (LOGO / "index.html").write_text(build_index(), encoding="utf-8")
    board, h = build_board(
        files, PROPOSTE, "PrintDesk – proposte di logo",
        "Sette direzioni: icona macOS 1024, piccola a 32 e 16 px (disegnate a parte), logotipo chiaro e scuro, "
        "versione senza HP. File in design/logo/, confronto in design/logo/index.html.",
        f"<h2>Il marchio HP</h2>{escape(NOTE)}", 478)
    (DESIGN / "Logo-Proposte.dc.html").write_text(board, encoding="utf-8")
    board2, h2 = build_board(
        files, VARIANTI, "PrintDesk – Pronta: varianti",
        "La proposta 1 scelta dall’utente, in quattro varianti. File in design/logo/01*-pronta-*, "
        "set finale in design/logo/export/.",
        escape(NOTE_VARIANTI), 490)
    (DESIGN / "Logo-Pronta.dc.html").write_text(board2, encoding="utf-8")
    print(json.dumps({"files": len(files), "board_h": h, "board_pronta_h": h2}))


if __name__ == "__main__":
    main()
