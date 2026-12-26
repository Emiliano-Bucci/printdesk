// T39: niente link per comprare le cartucce, in nessuna vista; gli avvisi
// dell'inchiostro restano, con la cartuccia, la percentuale e le pagine.
import type { Page } from "@playwright/test";
import type { ScenarioName } from "../src/e2e/scenarios";
import { FOUND } from "../src/e2e/scenarios/printer";
import { ENVY } from "../src/e2e/scenarios/stampanti";
import { backend, chooseFiles, expect, goTo, makePdf, openApp, pill, pillDetail, pillPanel, printButton, test } from "./fixtures";
import { cartridge } from "./aiuti/stampante";
import { CASA, MARTA, remember } from "./aiuti/stampanti";

/** La fascia di un avviso, per tono */
const bands = (page: Page, tone: "ambra" | "rosso") => page.locator(`[data-band][data-tone="${tone}"]`);

/** I tre avvisi dell'inchiostro: la fascia, il suo testo e il rimedio */
const AVVISI: { scenario: ScenarioName; tone: "ambra" | "rosso"; title: string; text: string; remedy: string | null }[] = [
  { scenario: "inchiostro-basso", tone: "ambra", title: "Colore quasi finito", text: "Restano circa 20 pagine a colori.", remedy: null },
  { scenario: "cartuccia-vuota", tone: "rosso", title: "La cartuccia a colori è vuota", text: "Cambiala per stampare a colori.", remedy: "Fatto, controlla" },
  { scenario: "cartuccia-mancante", tone: "rosso", title: "Manca la cartuccia a colori", text: "Mettila al suo posto: senza non stampa.", remedy: "Fatto, controlla" },
];

const toBuy = (page: Page) =>
  page.getByRole("button", { name: /compra|acquista|cartucce hp/i }).or(page.getByRole("link", { name: /compra|acquista|cartucce hp/i }));

test("cartucce: nessun link per l'acquisto", async ({ page }) => {
  for (const { scenario, tone } of AVVISI) {
    await openApp(page, { scenario });
    await expect(bands(page, tone), scenario).toBeVisible({ timeout: 10_000 });
    await expect(toBuy(page), `${scenario}, Scrivania`).toHaveCount(0);
    await pill(page).click();
    await expect(pillPanel(page)).toBeVisible();
    await expect(toBuy(page), `${scenario}, riquadro della pillola`).toHaveCount(0);
    await page.keyboard.press("Escape");
    await goTo(page, "Stampanti");
    await expect(cartridge(page, "Nero", 30)).toBeVisible();
    await expect(toBuy(page), `${scenario}, pagina Stampante`).toHaveCount(0);
  }
});

test("cartucce: gli avvisi restano", async ({ page }) => {
  for (const { scenario, tone, title, text, remedy } of AVVISI) {
    await openApp(page, { scenario });
    const band = bands(page, tone);
    await expect(band, scenario).toHaveCount(1, { timeout: 10_000 });
    await expect(band).toContainText(title);
    await expect(band).toContainText(text);
    await expect(band.getByRole("button")).toHaveCount(remedy ? 1 : 0);
    if (remedy) {
      // Il rimedio rilegge lo stato: si contano solo le letture chieste a mano, le altre partono da sole
      const reads = async () => (await backend(page, "calls")).filter((c) => c.cmd === "printer_status" && (c.args as { manual?: boolean }).manual === true).length;
      // Un clic durante una lettura automatica non ne apre un'altra (usePoll, una alla volta): si riprova
      await expect(async () => {
        await band.getByRole("button", { name: remedy, exact: true }).click();
        expect(await reads()).toBeGreaterThan(0);
      }).toPass({ timeout: 5_000 });
    }
    if (scenario === "inchiostro-basso") await expect(pillDetail(page)).toHaveText("colore al 12%");
  }
});

test("cartucce: un'altra stampante", async ({ page }) => {
  await remember(page, CASA, MARTA);
  await openApp(page, { scenario: "stampanti-tre", savedPrinter: false });
  const main = page.getByRole("main");
  await goTo(page, "Stampanti");
  await expect(main.getByText(/^Cartucce HP 302\./)).toBeVisible();
  // Passando alla Envy (cartucce 305) spariscono nome e pagine, e restano le percentuali
  await main.getByRole("button", { name: `Usa ${MARTA.name}` }).click();
  await expect(main.getByText(/^Non conosco la resa di queste cartucce, quindi non stimo le pagine;/)).toBeVisible();
  await expect(cartridge(page, "Nero", 80)).toBeVisible();
  await expect(cartridge(page, "Colore", 70)).toBeVisible();
  await expect(main.getByText(/HP 302|≈/)).toHaveCount(0);
  await goTo(page, "Scrivania");
  await expect(main.getByText("80%")).toBeVisible();
  await expect(main.getByText(/pagine$/).filter({ hasText: "≈" })).toHaveCount(0);
  await pill(page).click();
  await expect(pillPanel(page).getByText("80%")).toBeVisible();
  await expect(pillPanel(page).getByText(/≈/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  // Lo scontrino dell'editor: i fogli, senza l'inchiostro
  await chooseFiles(page, { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(2) });
  await expect(printButton(page)).toBeEnabled();
  await expect(page.getByText("Inchiostro prima e dopo la stampa, una stima:")).toHaveCount(0);
  // Tornando alla prima si stima di nuovo
  await pill(page).click();
  await pillPanel(page).getByRole("button", { name: "Usa Casa" }).click();
  await expect(page.getByText("Inchiostro prima e dopo la stampa, una stima:")).toHaveCount(1);
});

test("cartucce: quelle di un'altra stampante allo stesso indirizzo non diventano le sue", async ({ page }) => {
  // Casa all'indirizzo dove risponde la Envy, che ha le 305
  await remember(page, { name: "Casa", found: { ...ENVY, uuid: FOUND.uuid } });
  await openApp(page, { scenario: "stampanti-tre", savedPrinter: false });
  await expect(pill(page)).toContainText("Non risponde");
  await goTo(page, "Stampanti");
  await page.waitForTimeout(800);
  expect((await backend(page, "calls")).filter((c) => c.cmd === "printer_details")).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("printdesk.cartridges"))).toBeNull();
});
