// Esporta in PNG le board HTML del design (design/proposte-ux/*.html),
// come riferimento per il confronto con l'app.
// Uso: node scripts/design-snap.mjs <cartella> <larghezza> <altezza> <file.html...> [--scale N] [--con-documenti]
// Con larghezza 1120 fotografa la finestra (.win) alle dimensioni dell'app;
// altrimenti la pagina intera. Nella finestra i documenti di esempio dentro i
// fogli sono nascosti (è il riferimento dei test: e2e/aiuti/design.ts);
// --con-documenti li lascia, per guardare la tavola com'è.
// --scale vale 1 come l'e2e (deviceScaleFactor).
import { mkdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const argv = process.argv.slice(2);
const samples = argv.indexOf("--con-documenti");
if (samples !== -1) argv.splice(samples, 1);
const at = argv.indexOf("--scale");
const scale = at === -1 ? 1 : Number(argv.splice(at, 2)[1]);
const [out, w, h, ...files] = argv;
if (!out || !(+w > 0) || !(+h > 0) || files.length === 0 || !(scale > 0)) {
  console.error("uso: node scripts/design-snap.mjs <cartella> <larghezza> <altezza> <file.html...> [--scale N] [--con-documenti]");
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: scale });
  for (const f of files) {
    await page.goto(pathToFileURL(path.resolve(f)).href);
    if (+w === 1120 && samples === -1) await page.addStyleTag({ content: ".sheet > .dc{visibility:hidden}" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    const win = +w === 1120 ? await page.$(".win") : null;
    const file = path.join(out, path.basename(f, ".html") + ".png");
    if (win) await win.screenshot({ path: file, animations: "disabled" });
    else await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
    console.log("ok", file);
  }
} finally {
  await browser.close();
}
