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
  ["primary", "zone"],
  ["primary", "card"],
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

// I token della contro-proposta (T3): i valori delle tavole Sistema e Sistema
// scuro, palette Argilla e pino. I nomi dei token restano quelli che i componenti
// usano; `error` è il blocco, `warning` l'avviso e `success` il fatto.

/** Un token di colore (anche annidato, "onPrussian.DEFAULT") così com'è scritto nella configurazione */
function token(path: string): unknown {
  let node: unknown = config.theme?.semanticTokens?.colors;
  for (const key of path.split(".")) node = (node as Record<string, unknown> | undefined)?.[key];
  return (node as { value?: unknown } | undefined)?.value;
}

/** Il valore di un token in un modo: un valore unico vale per tutti e due */
function tokenIn(path: string, mode: Mode): string | undefined {
  const value = token(path);
  const hex = typeof value === "string" ? value : (value as Record<string, unknown> | undefined)?.[mode];
  return typeof hex === "string" ? hex.toUpperCase() : undefined;
}

/** [token, chiaro, scuro] */
const SYSTEM: [string, string, string][] = [
  ["zone", "#F3EEE6", "#161C1A"],
  ["card", "#FFFFFF", "#1F2725"],
  ["text", "#22261F", "#E9E8E0"],
  ["muted", "#5F6158", "#A3AAA2"],
  ["divider", "#DCD3C4", "#33403C"],
  ["primary", "#2E5B44", "#A9D0C1"],
  ["prussian", "#E5DCCF", "#111615"],
  ["onPrussian.DEFAULT", "#393D35", "#CCCFC7"],
  ["error", "#B53A0A", "#F08A5D"],
  ["warning", "#B7791F", "#E0A84A"],
  ["success", "#2A7850", "#5FC08E"],
  ["ink.cyan", "#1EA7D6", "#1EA7D6"],
  ["ink.magenta", "#D94A92", "#D94A92"],
  ["ink.yellow", "#F0C330", "#F0C330"],
];

describe("token della contro-proposta", () => {
  for (const [name, light, dark] of SYSTEM) {
    it(`${name}: ${light} in chiaro e ${dark} in scuro`, () => {
      expect({ base: tokenIn(name, "base"), _dark: tokenIn(name, "_dark") }).toEqual({ base: light, _dark: dark });
    });
  }

  it("il pulsante sotto il puntatore è #264E3A in chiaro", () => {
    expect(tokenIn("primaryHover", "base")).toBe("#264E3A");
  });

  // Al buio il primario è chiaro e il suo testo scuro: la coppia si controlla nei due modi
  for (const mode of MODES) {
    for (const bg of ["primary", "primaryHover", "ctl.primaryActive"]) {
      it(`${mode === "base" ? "chiaro" : "scuro"}: onPrimary su ${bg} almeno 4,5:1`, () => {
        expect(contrast(tokenIn("onPrimary.DEFAULT", mode)!, tokenIn(bg, mode)!)).toBeGreaterThanOrEqual(MIN);
      });
    }
  }

  it("i raggi 2, 8 e 14 px ci sono", () => {
    const radii = Object.values(config.theme?.tokens?.radii ?? {}).map((r) => (r as { value?: unknown }).value);
    expect(radii).toEqual(expect.arrayContaining(["2px", "8px", "14px"]));
  });

  it("il font del testo è Bricolage Grotesque, senza Fredoka", () => {
    const body = String((config.theme?.tokens?.fonts as Record<string, { value?: unknown }> | undefined)?.body?.value);
    expect(body.split(",")[0].trim().replace(/["']/g, "")).toBe("Bricolage Grotesque");
    expect(JSON.stringify(config)).not.toContain("Fredoka");
  });
});

// I colori fissi (T3/AC5): il blocco si legge come testo su `card` e su
// `zone`; il fatto come testo su `card` e come pallino o icona (3:1) su
// `zone`; l'avviso come pallino, bordo o icona (3:1) su tutti e due. Il
// testo delle fasce ambra usa `text`.

/** [token, sfondo, minimo] */
const FIXED: [string, string, number][] = [
  ["error", "card", 4.5],
  ["error", "zone", 4.5],
  ["success", "card", 4.5],
  ["success", "zone", 3],
  ["warning", "card", 3],
  ["warning", "zone", 3],
];

describe("colori fissi: contrasto", () => {
  for (const mode of MODES) {
    for (const [fg, bg, min] of FIXED) {
      it(`${mode === "base" ? "chiaro" : "scuro"}: ${fg} su ${bg} almeno ${String(min).replace(".", ",")}:1`, () => {
        const ratio = contrast(role(fg, mode), role(bg, mode));
        expect(ratio, `${fg} ${role(fg, mode)} su ${bg} ${role(bg, mode)}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(min);
      });
    }
  }
});
