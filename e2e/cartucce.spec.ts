// T39: niente link per comprare le cartucce, in nessuna vista; gli avvisi
// dell'inchiostro restano, con la cartuccia, la percentuale e le pagine.
import type { Page } from "@playwright/test";
import type { ScenarioName } from "../src/e2e/scenarios";
import { backend, expect, goTo, openApp, pill, pillDetail, pillPanel, test } from "./fixtures";
import { cartridge } from "./aiuti/stampante";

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
    await goTo(page, "Stampante");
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
