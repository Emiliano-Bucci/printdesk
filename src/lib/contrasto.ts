// Il rapporto di contrasto WCAG 2.2 fra un testo e il suo fondo, con i colori
// come li scrive il browser (getComputedStyle) o il catalogo. I fondi vanno dal
// più vicino al testo verso la pagina: si compongono quelli trasparenti fino al
// primo opaco (quelli sotto non si vedono); se nessuno è opaco, sotto c'è il
// bianco della pagina. Lo usano le prove dei colori (e2e/contrasto.ts).

/** Un colore come canali 0–255 e trasparenza 0–1 */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const BIANCO: Rgba = { r: 255, g: 255, b: 255, a: 1 };

/**
 * Un colore CSS: "#RGB", "#RRGGBB", "#RRGGBBAA", "rgb(…)", "rgba(…)" (con le
 * virgole o con gli spazi e la barra), "color(srgb …)" di WebKit, "transparent".
 * null se non si legge.
 */
export function leggiColore(css: string): Rgba | null {
  const s = css.trim().toLowerCase();
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3,8})$/.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const srgb = s.startsWith("color(");
  if (!srgb && !s.startsWith("rgb")) return null;
  const nums = s.match(/-?[\d.]+(?:e-?\d+)?%?/g);
  if (!nums || nums.length < 3) return null;
  const valore = (t: string, scala: number) => (t.endsWith("%") ? (parseFloat(t) / 100) * scala : parseFloat(t));
  const canale = (t: string) => (srgb ? valore(t, 1) * 255 : valore(t, 255));
  return {
    r: canale(nums[0]),
    g: canale(nums[1]),
    b: canale(nums[2]),
    a: nums[3] === undefined ? 1 : Math.min(1, Math.max(0, valore(nums[3], 1))),
  };
}

/** `sopra` composto su `sotto` (opaco), secondo la sua trasparenza */
function componi(sopra: Rgba, sotto: Rgba): Rgba {
  const mix = (a: number, b: number) => a * sopra.a + b * (1 - sopra.a);
  return { r: mix(sopra.r, sotto.r), g: mix(sopra.g, sotto.g), b: mix(sopra.b, sotto.b), a: 1 };
}

/** Il fondo che si vede: i livelli dal più vicino in giù, composti fino al primo opaco (bianco se nessuno lo è) */
export function fondoComposto(fondi: readonly string[]): Rgba {
  const livelli: Rgba[] = [];
  for (const f of fondi) {
    const c = leggiColore(f);
    if (!c || c.a <= 0) continue;
    livelli.push(c);
    if (c.a >= 1) break;
  }
  return livelli.reduceRight((sotto, sopra) => componi(sopra, sotto), BIANCO);
}

/** La luminanza relativa WCAG di un colore opaco */
export function luminanza(c: Rgba): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** Il rapporto WCAG fra due colori opachi (da 1 a 21, l'ordine non conta) */
export function rapportoFra(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminanza(a), luminanza(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Il rapporto di contrasto fra il testo e i fondi su cui sta (dal più vicino
 * verso la pagina). Un testo trasparente si compone sul fondo che si vede.
 * Un colore che non si legge vale come nero.
 */
export function rapporto(testo: string, fondi: readonly string[]): number {
  const fondo = fondoComposto(fondi);
  const t = leggiColore(testo) ?? { r: 0, g: 0, b: 0, a: 1 };
  return rapportoFra(t.a >= 1 ? t : componi(t, fondo), fondo);
}

/** La soglia WCAG AA di un testo: 3:1 se è grande (24 px, o 18,66 px in grassetto), altrimenti 4,5:1 */
export function soglia(fontSizePx: number, fontWeight: number): number {
  return fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700) ? 3 : 4.5;
}
