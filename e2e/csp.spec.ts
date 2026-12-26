// L'app vera (il build di produzione) sotto la CSP di tauri.conf.json, servita
// da `vite preview`: pdf.js con il suo worker e le foto devono funzionare, e
// nessuna risorsa deve essere bloccata. Il finto backend delle altre prove
// esiste solo nel server di sviluppo: qui la parte Rust è una piccola
// risposta fissa iniettata prima che la pagina parta (fuori dalla CSP).
import { readFileSync } from "node:fs";
import { readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { FOUND, SCENARIOS } from "../src/e2e/scenarios";
import { chooseFiles, makePdf, makePng, printButton, printTile, sheetsBox, zoneWord } from "./fixtures";

const load = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`./replay/officejet/${name}.json`, import.meta.url), "utf8"));

const PRINTER = {
  target: { host: FOUND.address, port: FOUND.port, path: FOUND.path },
  label: "OfficeJet 3830",
  uuid: FOUND.uuid,
};

interface CspWindow {
  __violations: string[];
  /** Le pagine ricevute: byte del JPEG e i suoi primi due */
  __pages: { bytes: number; soi: boolean; name: string }[];
  __TAURI_INTERNALS__: {
    invoke: (cmd: string, args: unknown) => Promise<unknown>;
    /** Per `listen` di @tauri-apps/api/event: l'id della callback (l'evento qui non arriva mai) */
    transformCallback: () => number;
  };
  /** Per l'`unlisten` di @tauri-apps/api/event */
  __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => void };
}

async function openBuiltApp(page: Page) {
  const console: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to|fake worker/i.test(m.text())) console.push(m.text());
  });
  await page.addInitScript(
    ({ printer, status, caps }) => {
      const w = window as unknown as CspWindow;
      w.__violations = [];
      w.__pages = [];
      document.addEventListener("securitypolicyviolation", (e) => w.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
      localStorage.setItem("printdesk.printer", JSON.stringify(printer));
      let polls = 0;
      let callbacks = 0;
      w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
      w.__TAURI_INTERNALS__ = {
        transformCallback: () => ++callbacks,
        invoke: async (cmd, args) => {
          // Gli eventi (listen di `document-opened`, unlisten): nessuno arriva
          if (cmd.startsWith("plugin:event|")) return cmd === "plugin:event|listen" ? ++callbacks : null;
          switch (cmd) {
            // I file aperti dal Mac, letti all'avvio: la coda è vuota, una busta di zero file
            case "take_opened_documents": {
              const header = new TextEncoder().encode(JSON.stringify({ name: "", files: [] }));
              const body = new Uint8Array(4 + header.length);
              new DataView(body.buffer).setUint32(0, header.length, true);
              body.set(header, 4);
              return body.buffer;
            }
            case "printer_status":
              return { ...status, checkedAt: Date.now() };
            case "printer_capabilities":
              return caps;
            // L'archivio delle scansioni, letto all'avvio
            case "list_scans":
              return [];
            case "print_page": {
              const body = new Uint8Array(args as ArrayBuffer);
              const headerLength = new DataView(body.buffer).getUint32(0, true);
              const header = JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + headerLength)));
              const jpeg = body.subarray(4 + headerLength);
              w.__pages.push({ bytes: jpeg.length, soi: jpeg[0] === 0xff && jpeg[1] === 0xd8, name: header.options.jobName });
              return w.__pages.length;
            }
            case "print_job_status":
              polls += 1;
              return polls % 2 === 0
                ? { state: "completed", message: null, reasons: [], finished: true }
                : { state: "processing", message: null, reasons: [], finished: false };
            default:
              throw { kind: "internal", message: `comando non previsto: ${cmd}` };
          }
        },
      };
    },
    { printer: PRINTER, status: SCENARIOS.pronta.status, caps: load("capabilities") },
  );
  await page.goto("/");
  await expect(zoneWord(page)).toHaveText("Pronta");
  await printTile(page).click();
  return console;
}

async function printAndCheck(page: Page, consoleViolations: string[], sheets: number) {
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
  const w = await page.evaluate(() => {
    const w = window as unknown as CspWindow;
    return { pages: w.__pages, violations: w.__violations };
  });
  expect(w.pages).toHaveLength(sheets);
  for (const p of w.pages) {
    expect(p.soi, `${p.name} non è un JPEG`).toBe(true);
    expect(p.bytes).toBeGreaterThan(10_000);
  }
  expect(w.violations).toEqual([]);
  expect(consoleViolations).toEqual([]);
}

test("PDF: pdf.js conta e rende le pagine con il suo worker, sotto la CSP", async ({ page }) => {
  const workers: string[] = [];
  page.on("worker", (w) => workers.push(w.url()));
  const violations = await openBuiltApp(page);
  await chooseFiles(page, { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
  await expect(sheetsBox(page)).toHaveText("3 pagine, solo fronte, a colori: 3 fogli A4.");
  await printAndCheck(page, violations, 3);
  // Il worker vero di pdf.js, non quello finto che gira nella pagina
  expect(workers.some((u) => /pdf\.worker/.test(u))).toBe(true);
});

test("foto PNG: misura dall'intestazione, decodifica e JPEG, sotto la CSP", async ({ page }) => {
  const violations = await openBuiltApp(page);
  await chooseFiles(page, { name: "mare.png", mimeType: "image/png", buffer: makePng(1600, 1200) });
  await expect(sheetsBox(page)).toHaveText(/^1 pagina, solo fronte, a colori: 1 foglio /);
  await printAndCheck(page, violations, 1);
});

test("react-spring: il riquadro della pillola si anima sotto la CSP", async ({ page }) => {
  const violations = await openBuiltApp(page);
  await page.getByRole("button", { name: /^Stato della stampante\b/ }).click();
  const panel = page.locator('[role="dialog"][aria-label="Stato della stampante"]');
  await expect(panel).toHaveCSS("opacity", "1");
  // Nel build il movimento c'è: mentre esce il riquadro è ancora nel DOM, sfumato
  const leaving = await panel.evaluate(async (el) => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
    return { there: el.isConnected, inert: (el as HTMLElement).inert, opacity: Number(getComputedStyle(el).opacity) };
  });
  expect(leaving).toMatchObject({ there: true, inert: true });
  expect(leaving.opacity).toBeLessThan(1);
  await expect(panel).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as CspWindow).__violations)).toEqual([]);
  expect(violations).toEqual([]);
});

test("la CSP è attiva: una richiesta verso internet viene bloccata", async ({ page }) => {
  await openBuiltApp(page);
  const blocked = await page.evaluate(async () => {
    try {
      await fetch("https://example.com/");
      return false;
    } catch {
      return true;
    }
  });
  expect(blocked).toBe(true);
  // L'evento della violazione può arrivare un attimo dopo il rifiuto di fetch
  const reported = () => page.evaluate(() => (window as unknown as CspWindow).__violations);
  await expect.poll(async () => (await reported()).some((v) => v.includes("connect-src") && v.includes("example.com"))).toBe(true);
});

test("la favicon c'è nel build, in SVG e in ICO", async ({ page, request }) => {
  const violations = await openBuiltApp(page);
  const icons = await page.locator('link[rel="icon"]').evaluateAll((links) =>
    links.map((l) => ({ href: (l as HTMLLinkElement).href, type: l.getAttribute("type") })),
  );
  expect(icons.map((i) => new URL(i.href).pathname)).toEqual(["/favicon.svg", "/favicon.ico"]);
  for (const { href, type } of icons) {
    const response = await request.get(href);
    expect(response.status(), href).toBe(200);
    const body = await response.body();
    if (type === "image/svg+xml") expect(body.toString("utf8")).toMatch(/^<svg /);
    // Un .ico comincia con 00 00 01 00
    else expect([...body.subarray(0, 4)]).toEqual([0, 0, 1, 0]);
  }
  expect(violations).toEqual([]);
});

// T42/AC3 sulla build: il tema scelto lo mette tema.js, prima dello script
// dell'app (qui bloccato), e la CSP lo lascia passare
test("tema: nella build c'è prima dello script dell'app", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.addInitScript(() => localStorage.setItem("printdesk.theme", JSON.stringify("dark")));
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("#root")).toBeEmpty();
});

// T2/INV1: i file aperti dal Mac arrivano dalla parte Rust, senza permessi
// nuovi per il webview. Le due CSP e i permessi sono quelli di oggi, scritti
// qui così come sono: nessun permesso `dialog:` o `fs:`, nessuna origine nuova.
const CSP =
  "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src ipc: http://ipc.localhost; worker-src 'self' blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'";
const DEV_CSP =
  "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src ipc: http://ipc.localhost ws://localhost:1420; worker-src 'self' blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'";
const PERMISSIONS = ["core:default", "core:window:allow-start-dragging", "opener:default"];

test("csp-e-permessi-invariati", () => {
  const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
  const conf = readJson("../src-tauri/tauri.conf.json");
  expect(conf.app.security).toEqual({ csp: CSP, devCsp: DEV_CSP });

  // Una sola capability, quella della finestra, con i tre permessi di oggi
  const capabilities = readdirSync(new URL("../src-tauri/capabilities/", import.meta.url));
  expect(capabilities).toEqual(["default.json"]);
  const capability = readJson("../src-tauri/capabilities/default.json");
  expect(capability.windows).toEqual(["main"]);
  expect(capability.permissions).toEqual(PERMISSIONS);
  const all = JSON.stringify(capability.permissions);
  expect(all).not.toMatch(/"(dialog|fs):/);
});
