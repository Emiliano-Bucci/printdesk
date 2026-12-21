// Aiuti dei test della stampa in corso: il pannello dell'editor mentre stampa
// (passi, pausa, risultato) e i suoi pulsanti.
import type { Page } from "@playwright/test";

/** Il pannello dell'editor durante la stampa: i passi, la pausa o il risultato */
export const runPanel = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
/** I passi della stampa in corso (prepara, invia, stampa), uno per riga */
export const runSteps = (page: Page) => runPanel(page).getByRole("list").first().getByRole("listitem");
/** Il pulsante Annulla stampa, durante la stampa o la pausa */
export const cancelRun = (page: Page) => runPanel(page).getByRole("button", { name: "Annulla stampa" });
/** Il pulsante che riprende una stampa non finita: "Riprendi da pagina 2", "Riprendi da pagina 2, copia 1" */
export const resumeRun = (page: Page, name: string | RegExp = /^Riprendi/) =>
  runPanel(page).getByRole("button", { name, exact: typeof name === "string" });
