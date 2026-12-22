// Aiuti dei test della stampa in corso: il pannello dell'editor mentre stampa
// (passi, pausa, risultato) e i suoi pulsanti.
import { expect, type Page } from "@playwright/test";
import { openMoreOptions, optionSwitch } from "./editor";

/** Il pannello dell'editor durante la stampa: i passi, la pausa o il risultato */
export const runPanel = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
/** I passi della stampa («Pagine pronte», «Inviate alla stampante», «Fogli usciti»), uno per riga */
export const runSteps = (page: Page) => runPanel(page).getByRole("list").first().getByRole("listitem");
/** Il pulsante che annulla: «Annulla la stampa» durante la stampa, «Annulla» nella pausa */
export const cancelRun = (page: Page) => runPanel(page).getByRole("button", { name: /^Annulla( la stampa)?$/ });
/** Il pulsante che riprende una stampa non finita: "Riprendi dal foglio 2", "Riprendi da pagina 2, copia 1" */
export const resumeRun = (page: Page, name: string | RegExp = /^Riprendi/) =>
  runPanel(page).getByRole("button", { name, exact: typeof name === "string" });

/** Un passo per nome: `runStep(page, "Fogli usciti")` */
export const runStep = (page: Page, title: string) => runSteps(page).filter({ has: page.getByText(title, { exact: true }) });
/** Il titoletto del pannello: «Stampa in corso», «Stampa in pausa», «Fronte e retro», «Stampa finita»… */
export const runTitle = (page: Page, name: string) => runPanel(page).getByRole("heading", { name, exact: true });
/** Com'è messo un passo, dal suo segno */
export type StepState = "fatto" | "in corso" | "fermo" | "da fare";

/** Un passo della stampa: il suo segno e quello che dice sotto il titolo */
export async function expectStep(page: Page, title: string, state: StepState, detail: string) {
  const step = runStep(page, title);
  await expect(step.getByText(detail, { exact: true })).toBeVisible();
  await expect(step.getByRole("img", { name: `${title}: ${state}`, exact: true })).toBeVisible();
}

/** Il primo foglio di `total` è nella stampante e nessuno è ancora uscito */
export const firstSheetWaiting = (page: Page, total = 3) =>
  runStep(page, "Inviate alla stampante").getByText(`Foglio 1 di ${total}`, { exact: true });

/** I fogli da girare, al posto dell'anteprima */
export const turnTitle = (page: Page) => page.getByRole("main").getByRole("heading", { name: "I fronti sono stampati", exact: true });
/** Le domande sul foglio di prova, al posto dell'anteprima */
export const testSheetTitle = (page: Page) =>
  page.getByRole("main").getByRole("heading", { name: "Com'è uscito il foglio di prova?", exact: true });
/** Una delle due domande sul foglio di prova: `testQuestion(page, /^Dietro all'1/)` */
export const testQuestion = (page: Page, name: string | RegExp) => page.getByRole("main").getByRole("group", { name });

/** Accende Fronte e retro nelle Altre opzioni, se non lo è già (la scelta resta salvata) */
export async function chooseDuplex(page: Page) {
  await openMoreOptions(page);
  const duplex = optionSwitch(page, "Fronte e retro");
  if ((await duplex.getAttribute("aria-checked")) !== "true") await duplex.click();
  await expect(duplex).toHaveAttribute("aria-checked", "true");
}

/**
 * Dal pannello Stampa: accende Fronte e retro, stampa il foglio di prova, gira
 * i fogli e arriva alle due domande
 */
export async function printTestSheet(page: Page) {
  await chooseDuplex(page);
  await page.getByRole("button", { name: "Stampa il foglio di prova" }).click();
  await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
  await expect(testSheetTitle(page)).toBeVisible({ timeout: 15_000 });
}

/** Il prossimo invio numero `send` (dal primo, contando i tentativi) è rifiutato: codice IPP 0x040B, come lo scenario "stampa-rifiutata" */
export const rejectSheet = (page: Page, send: number) =>
  page.evaluate((n) => {
    window.__e2e.faults.push({
      send: n,
      error: { kind: "rejected", message: "la stampante non accetta queste opzioni o questo formato (codice IPP 0x040B)" },
    });
  }, send);
