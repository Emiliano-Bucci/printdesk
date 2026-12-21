// La fascia comune (T24): un problema alla volta, in alto, con il suo rimedio.
// Toni della tavola Sistema (design/proposte-ux/cp/sistema.html): rosso per i
// blocchi, ambra per gli avvisi, blu per le domande. Testi dal catalogo
// (docs/design/catalogo/scrivania.md).
//
// Come si trova la fascia (la firma di Band.tsx):
// - l'elemento della fascia ha `data-band` e `data-tone` = "rosso" | "ambra" | "blu";
// - dentro, `data-part="title"` per il titolo, `data-part="text"` per il testo;
// - il pulsante principale (il rimedio) ha `data-part="primary"`, al massimo uno.
import type { Locator, Page } from "@playwright/test";
import {
  expect,
  goTo,
  openApp,
  openPrint,
  pill,
  pillPanel,
  printTile,
  test,
  waitForCalls,
  type ScenarioName,
} from "./fixtures";

type Tone = "rosso" | "ambra" | "blu";

/** Tutte le fasce della pagina, o solo quelle di un tono */
const bands = (scope: Page | Locator, tone?: Tone) =>
  scope.locator(tone ? `[data-band][data-tone="${tone}"]` : "[data-band]");
const part = (band: Locator, name: "title" | "text" | "primary") => band.locator(`[data-part="${name}"]`);

/** Un testo del catalogo come espressione: il trattino di «Wi-Fi» può essere quello che non va a capo */
const exact = (text: string) =>
  new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/-/g, "[-\u2011]")}$`);

interface Block {
  scenario: ScenarioName;
  /** L'ultimo stato salvato dall'avvio precedente, se diverso dallo scenario */
  savedStatus?: ScenarioName;
  title: string;
  text: string;
  /** Il rimedio; nessuno per lo sportello, che basta chiudere (catalogo) */
  primary: string | null;
  /** Gli altri pulsanti della fascia */
  others?: string[];
}

const BLOCKS: Block[] = [
  {
    scenario: "carta-finita",
    title: "Carta finita",
    text: "Metti fogli A4 nel vassoio.",
    primary: "Ho messo la carta",
  },
  {
    scenario: "carta-inceppata",
    title: "Carta inceppata",
    text: "Apri lo sportello, togli il foglio con delicatezza e richiudi.",
    primary: "Fatto, controlla",
  },
  {
    scenario: "coperchio-aperto",
    title: "Sportello aperto",
    text: "Chiudi lo sportello delle cartucce: la stampa riparte da sola.",
    primary: null,
  },
  {
    scenario: "non-risponde",
    savedStatus: "pronta",
    title: "La stampante non risponde",
    text: "È spenta, o non è sulla stessa rete Wi-Fi del Mac. Riprovo da solo ogni 30 secondi.",
    primary: "Riprova ora",
    others: ["Cosa controllare"],
  },
  {
    scenario: "stampa-bloccata",
    savedStatus: "pronta",
    title: "La stampante non stampa",
    text: "È accesa e lo scanner risponde, ma la stampa non parte.",
    primary: "Riprova ora",
    others: ["Cosa controllare"],
  },
];

for (const b of BLOCKS) {
  test(`fascia: i blocchi — ${b.title}`, async ({ page }) => {
    await openApp(page, { scenario: b.scenario, ...(b.savedStatus && { savedStatus: b.savedStatus }) });
    const band = bands(page, "rosso");
    await expect(band).toHaveCount(1, { timeout: 10_000 });
    // Una sola fascia: il blocco
    await expect(bands(page)).toHaveCount(1);
    await expect(part(band, "title")).toHaveText(b.title);
    await expect(part(band, "text")).toHaveText(exact(b.text));

    const primary = part(band, "primary");
    if (b.primary) {
      await expect(primary).toHaveCount(1);
      await expect(primary).toHaveText(b.primary);
      await expect(primary).toHaveRole("button");
    } else {
      await expect(primary).toHaveCount(0);
    }
    for (const name of b.others ?? []) await expect(band.getByRole("button", { name })).toBeVisible();

    // In alto: sopra le azioni della Scrivania
    const bandBox = await band.boundingBox();
    const tileBox = await printTile(page).boundingBox();
    expect(bandBox).not.toBeNull();
    expect(tileBox).not.toBeNull();
    expect(bandBox!.y + bandBox!.height).toBeLessThanOrEqual(tileBox!.y);
  });
}

test("fascia: inchiostro basso", async ({ page }) => {
  // Colore al 12% (≈ 20 pagine), nero al 30%
  await openApp(page, { scenario: "inchiostro-basso" });
  const band = bands(page, "ambra");
  await expect(band).toHaveCount(1, { timeout: 10_000 });
  await expect(bands(page, "rosso")).toHaveCount(0);
  await expect(part(band, "title")).toHaveText("Colore quasi finito");
  await expect(part(band, "text")).toContainText("Restano circa 20 pagine a colori.");
  await expect(band.getByRole("button", { name: "Compra cartucce" })).toBeVisible();

  const bandBox = await band.boundingBox();
  const tileBox = await printTile(page).boundingBox();
  expect(bandBox!.y + bandBox!.height).toBeLessThanOrEqual(tileBox!.y);
});

test("fascia: nuovo indirizzo", async ({ page }) => {
  const expectMoved = async (scope: Locator) => {
    const band = bands(scope, "blu");
    await expect(band).toHaveCount(1, { timeout: 10_000 });
    await expect(part(band, "title")).toHaveText("La stampante ha un indirizzo nuovo");
    await expect(part(band, "text")).toContainText("192.168.1.40");
    await expect(part(band, "primary")).toHaveCount(1);
    await expect(part(band, "primary")).toHaveText("Usa il nuovo indirizzo");
    await expect(band.getByRole("button", { name: "No, lascia stare" })).toBeVisible();
    return band;
  };

  // Le pagine che oggi mostrano la scheda del nuovo indirizzo: Scrivania, Stampante, editor
  await openApp(page, { scenario: "nuovo-indirizzo", savedStatus: "pronta" });
  const main = page.getByRole("main");
  await expectMoved(main);
  await goTo(page, "Stampante");
  await expectMoved(main);
  await goTo(page, "Scrivania");

  // No, lascia stare: la fascia se ne va e l'indirizzo salvato resta quello di prima
  const band = await expectMoved(main);
  await band.getByRole("button", { name: "No, lascia stare" }).click();
  await expect(bands(page, "blu")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("printdesk.printer") ?? "")).not.toContain("192.168.1.40");
});

test("fascia: nuovo indirizzo — nell'editor", async ({ page }) => {
  await openPrint(page, { scenario: "nuovo-indirizzo", savedStatus: "pronta" });
  const band = bands(page.getByRole("main"), "blu");
  await expect(band).toHaveCount(1, { timeout: 10_000 });
  await expect(part(band, "title")).toHaveText("La stampante ha un indirizzo nuovo");
  await expect(part(band, "primary")).toHaveText("Usa il nuovo indirizzo");
  await expect(band.getByRole("button", { name: "No, lascia stare" })).toBeVisible();
});

interface StatusWindow {
  __TAURI_INTERNALS__: { invoke: (cmd: string, args: unknown, options?: unknown) => Promise<unknown> };
}

test("fascia: un problema alla volta", async ({ page }) => {
  await openApp(page, { scenario: "carta-finita" });
  await expect(pill(page)).toContainText("Serve carta", { timeout: 10_000 });
  // Nessuno scenario ha insieme carta finita e inchiostro basso: da qui lo
  // stato dello scenario arriva con il colore al 12% (come replay.spec.ts)
  const before = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length);
  await page.evaluate(() => {
    const w = window as unknown as StatusWindow;
    const mock = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (cmd, args, options) => {
      const result = await mock(cmd, args, options);
      if (cmd !== "printer_status") return result;
      const status = result as { markers: { kind: string; level: number | null }[]; reasons: unknown[] };
      return {
        ...status,
        markers: status.markers.map((m) => (m.kind === "color" ? { ...m, level: 12 } : m)),
        reasons: [...status.reasons, { keyword: "marker-supply-low", severity: "warning" }],
      };
    };
  });
  await waitForCalls(page, "printer_status", before + 2);
  // Lo stato con l'inchiostro basso è arrivato all'app
  await pill(page).click();
  await expect(pillPanel(page)).toContainText("12%");
  await page.keyboard.press("Escape");
  await expect(pillPanel(page)).toHaveCount(0);

  const band = bands(page, "rosso");
  await expect(band).toHaveCount(1);
  await expect(part(band, "title")).toHaveText("Carta finita");
  await expect(bands(page)).toHaveCount(1);
  await expect(bands(page, "ambra")).toHaveCount(0);
  await expect(page.getByText("Colore quasi finito")).toHaveCount(0);
});
