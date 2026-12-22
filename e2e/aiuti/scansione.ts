// Aiuti dei test della Scansione: il pannello "Scansiona più pagine"
// dell'editor in modalità scansione.
import type { Page } from "@playwright/test";
import { expect, openApp, SCAN_NOW, scanTile, type ScenarioName } from "../fixtures";

/** Il titolo del pannello dell'editor in modalità scansione: da T17 si legge solo con il lettore di schermo (le tavole non lo disegnano) */
export const scanPanelTitle = (page: Page) => page.getByRole("heading", { name: "Scansiona più pagine" });
/** Il pannello dell'editor in modalità scansione, con il titolo "Scansiona più pagine" */
export const scanPanel = (page: Page) => page.getByRole("complementary").filter({ has: scanPanelTitle(page) });
/** Il pulsante Scansiona del pannello "Scansiona più pagine" (la schermata Scansione non c'è più, T6) */
export const scanButton = (page: Page) => scanPanel(page).getByRole("button", { name: "Scansiona", exact: true });
/**
 * Cosa dice la modalità scansione: la fascia del pannello (un errore, o perché
 * non si scansiona), la riga sopra i pulsanti, o il testo sotto il disegno del
 * vetro. L'ultima nell'ordine della pagina: il pannello viene dopo il disegno
 */
export const statusLine = (page: Page) => page.getByRole("main").locator('[role="status"], [data-band]').last();
/** La fascia nel pannello della scansione */
export const scanBand = (page: Page) => scanPanel(page).locator("[data-band]");
/** Le righe sotto le miniature della colonna: "1", "2", "3 · in corso" */
export const scanPageLabels = (page: Page) => page.getByRole("region", { name: "Pagine" }).getByText(/^\d+( · in corso)?$/);
/** "Un'altra pagina", con almeno una pagina arrivata */
export const anotherPageButton = (page: Page) => scanPanel(page).getByRole("button", { name: "Un'altra pagina", exact: true });

/** L'app in modalità scansione dal riquadro della Scrivania, con lo scanner trovato */
export async function openScanMode(page: Page, scenario: ScenarioName = "pronta") {
  await openApp(page, { scenario });
  await scanTile(page).click();
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
}

/** Una pagina alla volta dal vetro, finché nella colonna ce ne sono `n` (dalla colonna vuota) */
export async function scanGlassPages(page: Page, n: number) {
  for (let i = 1; i <= n; i++) {
    await (i === 1 ? scanButton(page) : anotherPageButton(page)).click();
    await expect(scanPageLabels(page)).toHaveText(Array.from({ length: i }, (_, k) => String(k + 1)), { timeout: 10_000 });
    await expect(anotherPageButton(page)).toBeEnabled({ timeout: 10_000 });
  }
}

/** Dall'alimentatore che si inceppa dopo due fogli (scenario "alimentatore-inceppato"): le due pagine e la fascia */
export async function jamAfterTwo(page: Page) {
  await openScanMode(page, "alimentatore-inceppato");
  await scanPanel(page).getByRole("button", { name: "Alimentatore", exact: true }).click();
  await scanButton(page).click();
  await expect(scanPageLabels(page)).toHaveText(["1", "2"], { timeout: 10_000 });
  await expect(scanBand(page)).toBeVisible({ timeout: 10_000 });
}

/**
 * La prima pagina arrivata in 19 secondi (scenario "scansione-pagine-lente") e
 * la seconda partita da 11,1: 58% e circa 8 secondi, come nella tavola. I
 * tempi sono quelli dell'orologio della prova (page.clock), fermo alla fine
 */
export async function secondPageUnderway(page: Page) {
  await page.clock.install({ time: SCAN_NOW });
  await openScanMode(page, "scansione-pagine-lente");
  const scanning = () => page.evaluate(() => window.__e2e.scanEvents.filter((e) => e.event === "scanning").length);
  await page.clock.pauseAt(new Date(SCAN_NOW + 60_000));
  const until = async (done: () => Promise<boolean>) => {
    for (let i = 0; i < 100 && !(await done()); i++) await page.clock.runFor(100);
    expect(await done()).toBe(true);
  };
  await scanButton(page).click();
  await until(async () => (await scanning()) === 1);
  // A salti (fastForward): runFor disegnerebbe ogni fotogramma, e WebKit ci mette un minuto
  await page.clock.fastForward(19_000);
  await until(() => anotherPageButton(page).isEnabled({ timeout: 200 }).catch(() => false));
  await anotherPageButton(page).click();
  await until(async () => (await scanning()) === 2);
  const started = await page.evaluate(() => window.__e2e.scanEventsAt[window.__e2e.scanEvents.map((e) => e.event).lastIndexOf("scanning")]);
  await page.clock.fastForward(started + 11_100 - (await page.evaluate(() => Date.now())));
}
