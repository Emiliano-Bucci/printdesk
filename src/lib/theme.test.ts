import { describe, expect, it } from "vitest";
import config from "../../panda.config";

// Il contrasto dei colori dei ruoli (lotto 6, T1): in modo chiaro e in modo
// scuro `text` e `muted` si leggono su `zone` e su `card`, ed `error` su
// `card`, con almeno 4,5:1 (WCAG AA per il testo normale). I valori si
// leggono da panda.config.ts: `base` è il modo chiaro, `_dark` quello scuro.

type Mode = "base" | "_dark";
const MODES: Mode[] = ["base", "_dark"];

/** Le coppie da controllare: [testo, sfondo] */
const PAIRS: [string, string][] = [
  ["text", "zone"],
  ["text", "card"],
  ["muted", "zone"],
  ["muted", "card"],
  ["error", "card"],
];

const MIN = 4.5;

/** Il valore di un ruolo in un modo, così com'è scritto nella configurazione (un esadecimale) */
function role(name: string, mode: Mode): string {
  const colors = config.theme?.semanticTokens?.colors as Record<string, { value?: unknown }> | undefined;
  const value = colors?.[name]?.value;
  const hex = typeof value === "string" ? value : (value as Record<string, unknown> | undefined)?.[mode];
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) {
    throw new Error(`il colore ${name} (${mode}) non è un esadecimale di 6 cifre: ${String(hex)}`);
  }
  return hex;
}

/** La luminanza relativa WCAG 2.x di un colore #RRGGBB */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("contrasto dei colori", () => {
  it("il calcolo del contrasto è quello WCAG (nero su bianco 21:1, bianco su bianco 1:1)", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    expect(contrast("#12305C", "#FFFFFF")).toBeGreaterThan(11);
  });

  for (const mode of MODES) {
    for (const [fg, bg] of PAIRS) {
      it(`${mode === "base" ? "chiaro" : "scuro"}: ${fg} su ${bg} almeno 4,5:1`, () => {
        const ratio = contrast(role(fg, mode), role(bg, mode));
        expect(ratio, `${fg} ${role(fg, mode)} su ${bg} ${role(bg, mode)}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(MIN);
      });
    }
  }
});
