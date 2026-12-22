// Screenshot di confronto della pagina Stampante.
import type { Page } from "@playwright/test";
import { leggibilita } from "../contrasto";
import { bgOf, zoneOf } from "../scuro/aiuti";
import { maintenanceButton, maintenanceRow, openPrinterPage, printerList, printerTitle } from "../aiuti/stampante";
import { expect, goTo, openApp, SCAN_NOW, settle, sidebar, test, zoneWord, type ScenarioName } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("stampante", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta");
    await goTo(page, "Stampante");
    // Da T20 lo stato è il titolo a sinistra e gli elenchi stanno a destra
    await expect(page.getByRole("main").getByRole("heading", { name: "Pronta", exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("region", { name: "Dalle altre app", exact: true })).toBeVisible();
    await snap(page, "stampante");
  });

  test("stampante: pulizia in corso", async ({ page }) => {
    await openApp(page, { scenario: "pulizia-in-corso" });
    // Lo scenario è in risparmio energetico: la pillola dice «A riposo»
    await expect(zoneWord(page)).toHaveText("A riposo");
    await goTo(page, "Stampante");
    const maintenance = page.getByRole("region", { name: "Manutenzione" });
    await maintenance.getByRole("button", { name: /^Pulisci le testine/ }).click();
    await expect(maintenance.getByRole("group", { name: /^Conferma/ })).toBeVisible();
    await snap(page, "stampante-pulizia-conferma");
    await maintenance.getByRole("group", { name: /^Conferma/ }).getByRole("button", { name: "Pulisci le testine" }).click();
    await expect(maintenance.getByRole("status")).toContainText("Sta pulendo le testine");
    await snap(page, "stampante-pulizia");
  });

  // Da T6 la barra laterale non ha lo stato: il risparmio energetico è la
  // parola «A riposo» della pillola, e lo screenshot è la barra senza blocco
  // (catalogo, sistema.md, «Risparmio energetico nella barra»)
  test("barra: risparmio energetico", async ({ page }) => {
    await openApp(page, { scenario: "risparmio-energetico" });
    await expect(zoneWord(page)).toHaveText("A riposo");
    await expect(sidebar(page)).not.toContainText("Risparmio energetico");
    await expect(sidebar(page)).toHaveScreenshot("barra-risparmio-energetico.png");
  });

  /** La pagina Stampante dello scenario, all'ora fissa */
  async function openPage(page: Page, scenario: ScenarioName, savedStatus: boolean | ScenarioName = true) {
    await page.clock.setFixedTime(SCAN_NOW);
    await openPrinterPage(page, scenario, { savedStatus });
  }
  /** Ferma e senza puntatore, poi lo scatto */
  async function still(page: Page) {
    await page.mouse.move(0, 0);
    await settle(page);
  }
  /** Conferma la pulizia e aspetta l'esito nella riga */
  async function clean(page: Page, scenario: ScenarioName, outcome: string) {
    await openPage(page, scenario);
    await maintenanceButton(page, "Pulisci").click();
    const row = maintenanceRow(page, "Pulisci le testine");
    await row.getByRole("button", { name: "Pulisci le testine", exact: true }).click();
    await expect(row).toContainText(outcome);
    await still(page);
  }

  /**
   * L'esito sotto la riga della pulizia ha il colore del token `tone`, in
   * chiaro e in scuro, e i suoi testi stanno almeno a 4,5:1
   */
  async function expectTone(page: Page, tone: "warning-text" | "error") {
    const row = maintenanceRow(page, "Pulisci le testine");
    const text = row.getByRole("status").locator("[data-selectable] > span").last();
    for (const scheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      // Il tema segue il sistema un istante dopo
      await expect.poll(() => bgOf(page.locator("body"))).toBe(zoneOf(scheme === "dark" ? "_dark" : "base"));
      const wanted = await page.evaluate((name) => {
        const probe = document.body.appendChild(document.createElement("span"));
        probe.style.color = `var(--colors-${name})`;
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      }, tone);
      await expect(text, scheme).toHaveCSS("color", wanted);
      await settle(page);
      expect(await leggibilita(page, row), scheme).toEqual([]);
    }
  }

  test("stampante: con un problema", async ({ page }) => {
    await openPage(page, "carta-finita");
    await expect(printerTitle(page, "Serve carta")).toBeVisible();
    await still(page);
    await snap(page, "stampante-problema");
  });

  test("stampante: stampa bloccata", async ({ page }) => {
    await openPage(page, "stampa-bloccata", "pronta");
    await expect(printerTitle(page, "La stampante non stampa")).toBeVisible({ timeout: 10_000 });
    await still(page);
    await snap(page, "stampante-stampa-bloccata");
  });

  test("stampante: manutenzione rifiutata", async ({ page }) => {
    await clean(page, "pulizia-rifiutata", "ha rifiutato");
    await expectTone(page, "error");
    await snap(page, "stampante-manutenzione-rifiutata");
  });

  test("stampante: occupata", async ({ page }) => {
    await clean(page, "stampante-occupata", "La stampante è occupata: riprova tra poco");
    await expectTone(page, "warning-text");
    await snap(page, "stampante-occupata");
  });

  test("stampante: pulizia senza risposta", async ({ page }) => {
    // Orologio finto da prima di aprire: poi si passa il tempo del comando
    await page.clock.install({ time: SCAN_NOW });
    await clean(page, "pulizia-senza-risposta", "non ha risposto");
    await expectTone(page, "warning-text");
    await snap(page, "stampante-pulizia-senza-risposta");
    await page.clock.fastForward(151_000);
    await expect(maintenanceRow(page, "Pulisci le testine")).toContainText("Se è partita, dovrebbe aver finito");
    await still(page);
    await expectTone(page, "warning-text");
    await snap(page, "stampante-pulizia-senza-risposta-dopo");
  });

  test("stampante: dettagli in parte", async ({ page }) => {
    await openPage(page, "dettagli-in-parte");
    await expect(page.getByRole("main").getByRole("heading", { name: "A riposo", exact: true })).toBeVisible();
    await expect(maintenanceRow(page, "Stampa una pagina di prova")).toBeVisible();
    await still(page);
    await snap(page, "stampante-dettagli-in-parte");
  });

  test("stampante: stand-by e spegnimento", async ({ page }) => {
    await openPage(page, "pronta");
    const power = printerList(page, "Energia");
    await expect(power).toContainText("Va a riposo dopo 15 minuti, si spegne dopo 2 ore");
    await power.getByRole("button", { name: /^Cambia/ }).click();
    await still(page);
    await expect(power).toHaveScreenshot("stampante-standby.png");
  });

  test("stampante: collegamento e cambio stampante", async ({ page }) => {
    await openPage(page, "pronta");
    const link = printerList(page, "Collegamento");
    await expect(link.getByRole("button", { name: "Cambia stampante", exact: true })).toBeEnabled();
    await expect(link).toContainText("192.168.1.20");
    await still(page);
    await expect(link).toHaveScreenshot("stampante-collegamento.png", { mask: [page.getByText(/Ultimo contatto/)] });
  });

  test("stampante: menu PDF del Mac", async ({ page }) => {
    await openPage(page, "pronta");
    const apps = printerList(page, "Dalle altre app");
    await apps.getByRole("button", { name: /^Aggiungi\b/ }).click();
    await expect(apps).toContainText("Nel menu PDF della finestra di stampa c'è «Stampa con PrintDesk».");
    await still(page);
    await expect(apps).toHaveScreenshot("stampante-menu-pdf.png");
  });
});
