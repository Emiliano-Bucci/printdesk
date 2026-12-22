// Le icone dell'app nei colori Argilla e pino (T35 del piano contro-proposta): ogni
// PNG di src-tauri/icons/ si disegna in una pagina, e il colore più frequente
// dei suoi pixel opachi (senza il bianco quasi puro della stampante, che
// vincerebbe sempre e non dice niente dei colori) è vicino (meno di 10 per canale) a un colore di
// .agents/design-context.md, mai a uno dei blu del logo di prima.
import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

const ROOT = new URL("../", import.meta.url);
const ICONS = new URL("src-tauri/icons/", ROOT);

/** I blu del logo di prima */
const OLD_BLUES = ["#12305C", "#1E4A86", "#0E2749", "#1F4F96", "#2F6CC7", "#E8F0F9", "#CFE0F5", "#CFDDEE", "#4A6488", "#A3B7D3", "#EAF1FA", "#3C5DDE", "#304CCC", "#1E31B1", "#121A8C", "#6C91FE", "#C3D4FE"];

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
};
const toHex = (rgb: Rgb) => `#${rgb.map((n) => n.toString(16).padStart(2, "0").toUpperCase()).join("")}`;
/** Meno di 10 di differenza su ogni canale */
const near = (a: Rgb, b: Rgb) => a.every((v, i) => Math.abs(v - b[i]) < 10);

const PALETTE = [
  ...new Set(
    (readFileSync(new URL(".agents/design-context.md", ROOT), "utf8").match(/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b/g) ?? []).map((h) =>
      toHex(toRgb(h)),
    ),
  ),
];

test("logo: icone nei colori Argilla e pino", async ({ page }) => {
  const pngs = readdirSync(ICONS)
    .filter((name) => name.endsWith(".png"))
    .sort();
  // Le icone di Tauri ci sono tutte, anche quelle di Windows (Square*Logo, StoreLogo)
  expect(pngs).toEqual(expect.arrayContaining(["32x32.png", "128x128.png", "128x128@2x.png", "icon.png", "StoreLogo.png", "Square150x150Logo.png"]));
  expect(PALETTE).toContain("#2E5B44");

  await page.setContent("<!doctype html><body></body>");
  const results: { name: string; color: string; problem?: string }[] = [];
  for (const name of pngs) {
    const src = `data:image/png;base64,${readFileSync(new URL(name, ICONS)).toString("base64")}`;
    // Il colore più frequente dei pixel opachi, dal canvas della pagina
    const rgb = await page.evaluate(async (dataUrl) => {
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      document.body.appendChild(img);
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("canvas 2d assente");
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const counts = new Map<number, number>();
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] !== 255) continue;
        // Il bianco della stampante non dice niente dei colori del logo
        if (data[i] >= 245 && data[i + 1] >= 245 && data[i + 2] >= 245) continue;
        const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      let best = -1;
      let bestCount = 0;
      for (const [key, count] of counts) {
        if (count > bestCount) {
          best = key;
          bestCount = count;
        }
      }
      if (best < 0) return null;
      return [(best >> 16) & 255, (best >> 8) & 255, best & 255] as [number, number, number];
    }, src);

    if (!rgb) {
      results.push({ name, color: "-", problem: "nessun pixel opaco" });
      continue;
    }
    const color = toHex(rgb);
    const old = OLD_BLUES.find((h) => near(rgb, toRgb(h)));
    if (old) results.push({ name, color, problem: `vicino al blu di prima ${old}` });
    else if (!PALETTE.some((h) => near(rgb, toRgb(h)))) results.push({ name, color, problem: "lontano dalla palette Argilla e pino" });
    else results.push({ name, color });
  }

  expect(
    results.filter((r) => r.problem),
    `colori più frequenti: ${results.map((r) => `${r.name} ${r.color}`).join(", ")}`,
  ).toEqual([]);
});
