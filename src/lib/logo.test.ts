// Il logo e le icone dell'app nei colori Argilla e pino (T35 del piano contro-proposta):
// gli SVG di design/logo/ usano solo colori della palette di
// .agents/design-context.md (più il bianco), e le icone dell'app (src-tauri/icons/,
// public/) sono le stesse di design/logo/export/, byte per byte.
//
// I file binari si leggono con node:fs: import.meta.glob di Vite dà testo, e
// un confronto byte per byte su testo decodificato non vale. Il typecheck di
// src/ non ha i tipi di Node (come vite.config.ts): qui sotto quelli che servono.
// @ts-expect-error type error without @types/node package
import * as nodeFs from "node:fs";
import { describe, expect, it } from "vitest";

interface Bytes {
  equals(other: Bytes): boolean;
  toString(encoding: "utf8"): string;
}
const fs = nodeFs as {
  readFileSync(path: URL): Bytes;
  readdirSync(path: URL): string[];
  statSync(path: URL): { isDirectory(): boolean };
};
const { readFileSync, readdirSync, statSync } = fs;

const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT));
const readText = (path: string) => read(path).toString("utf8");

/** I blu dei loghi di prima (Prussia e Mirtillo): non devono comparire più */
const OLD_BLUES = ["#12305C", "#1E4A86", "#0E2749", "#1F4F96", "#2F6CC7", "#E8F0F9", "#CFE0F5", "#CFDDEE", "#4A6488", "#A3B7D3", "#EAF1FA", "#3C5DDE", "#304CCC", "#1E31B1", "#121A8C", "#6C91FE", "#C3D4FE"];

/** "#abc" → "#AABBCC", "#aabbcc" → "#AABBCC" */
const normHex = (hex: string) => {
  const h = hex.slice(1).toUpperCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join("") : h}`;
};

/** I colori scritti in .agents/design-context.md, più il bianco */
const allowedColors = () => {
  const found = readText(".agents/design-context.md").match(/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b/g) ?? [];
  return new Set([...found.map(normHex), "#FFFFFF"]);
};

/** Gli SVG di una cartella, con le sottocartelle (percorsi dalla radice del repo) */
const svgsIn = (dir: string): string[] =>
  readdirSync(new URL(dir, ROOT)).flatMap((name) => {
    const path = `${dir}${name}`;
    if (statSync(new URL(path, ROOT)).isDirectory()) return svgsIn(`${path}/`);
    return name.endsWith(".svg") ? [path] : [];
  });

/** Valori di colore che non sono colori: niente da controllare */
const NOT_A_COLOR = /^(none|transparent|currentColor|inherit|url\(.*\))$/i;

/**
 * Tutti i colori di un SVG, normalizzati in "#RRGGBB": esadecimali, rgb() e i
 * nomi CSS negli attributi e negli stili di colore. Un colore con un nome che
 * non è "white" resta com'è e quindi non è mai nella palette.
 */
const colorsOf = (svg: string) => {
  const colors: string[] = [];
  for (const m of svg.matchAll(/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b/g)) {
    // Gli id dei riferimenti (url(#p1ahg), href="#x") non sono colori
    const before = svg.slice(Math.max(0, m.index - 5), m.index);
    if (/url\($|href="$|href='$/.test(before)) continue;
    colors.push(normHex(m[0]));
  }
  for (const m of svg.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
    colors.push(`#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0").toUpperCase()).join("")}`);
  }
  for (const m of svg.matchAll(/(?:fill|stroke|stop-color|color|flood-color|lighting-color)\s*[=:]\s*["']?([A-Za-z][\w-]*(?:\([^)]*\))?)/g)) {
    const value = m[1];
    if (NOT_A_COLOR.test(value) || /^rgba?\(/i.test(value)) continue;
    colors.push(value.toLowerCase() === "white" ? "#FFFFFF" : value);
  }
  return colors;
};

describe("logo", () => {
  it("logo: solo colori Argilla e pino", () => {
    const allowed = allowedColors();
    // La palette Argilla e pino c'è davvero, altrimenti il confronto non vale
    expect(allowed.has("#2E5B44")).toBe(true);

    const files = [...svgsIn("design/logo/").filter((p) => !p.includes("/sorgente/"))];
    expect(files.filter((p) => !p.includes("/export/")).length).toBeGreaterThan(0);
    expect(files.filter((p) => p.includes("/export/")).length).toBeGreaterThan(0);

    const outside: string[] = [];
    const old: string[] = [];
    for (const file of files) {
      const colors = colorsOf(readText(file));
      expect(colors.length, `${file}: nessun colore trovato`).toBeGreaterThan(0);
      for (const c of new Set(colors)) {
        if (!allowed.has(c)) outside.push(`${file}: ${c}`);
        if (OLD_BLUES.includes(c)) old.push(`${file}: ${c}`);
      }
    }
    expect(old, "blu del logo di prima").toEqual([]);
    expect(outside, "colori fuori da .agents/design-context.md").toEqual([]);
  });

  it("logo: icone dell'app aggiornate", () => {
    const pairs: [string, string][] = [
      ...["32x32.png", "128x128.png", "128x128@2x.png", "icon.png", "icon.icns", "icon.ico"].map(
        (name): [string, string] => [`src-tauri/icons/${name}`, `design/logo/export/${name}`],
      ),
      ...["favicon.svg", "favicon.ico"].map((name): [string, string] => [`public/${name}`, `design/logo/export/${name}`]),
    ];
    const different = pairs.filter(([app, exported]) => !read(app).equals(read(exported))).map(([app]) => app);
    expect(different, "icone dell'app diverse da design/logo/export/").toEqual([]);

    // Le icone copiate sono quelle nuove: la favicon dell'app è nei colori Argilla e pino
    const allowed = allowedColors();
    const favicon = new Set(colorsOf(readText("public/favicon.svg")));
    expect([...favicon].filter((c) => OLD_BLUES.includes(c)), "public/favicon.svg: blu di prima").toEqual([]);
    expect([...favicon].filter((c) => !allowed.has(c)), "public/favicon.svg: colori fuori palette").toEqual([]);
  });
});
