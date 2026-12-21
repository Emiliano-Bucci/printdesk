// Aiuti dei test della Scansione: il pannello "Scansiona più pagine"
// dell'editor in modalità scansione.
import type { Page } from "@playwright/test";

/** Il titolo del pannello dell'editor in modalità scansione */
export const scanPanelTitle = (page: Page) => page.getByRole("heading", { name: "Scansiona più pagine" });
/** Il pannello dell'editor in modalità scansione, con il titolo "Scansiona più pagine" */
export const scanPanel = (page: Page) => page.getByRole("complementary").filter({ has: scanPanelTitle(page) });
/** Il pulsante Scansiona del pannello "Scansiona più pagine" (la schermata Scansione non c'è più, T6) */
export const scanButton = (page: Page) => scanPanel(page).getByRole("button", { name: "Scansiona", exact: true });
/** Nel pannello "Scansiona più pagine", il riquadro dei consigli: il consiglio, il motivo per non scansionare o l'errore */
export const statusLine = (page: Page) => scanPanel(page).getByRole("status");
