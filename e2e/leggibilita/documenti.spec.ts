// La leggibilità di Documenti (T33/AC8 e T33/AC9), in chiaro e in scuro: un test
// per ogni voce del catalogo (docs/design/catalogo/documenti.md) con
// `Task scuro: T33`. Come si misura sta in e2e/aiuti/leggibilita.ts.
//
// La radice è la pagina di Documenti (`main`): la barra laterale e la barra
// del titolo sono del tronco (e2e/leggibilita/tronco.spec.ts). L'avviso con
// Annulla sparisce dopo 6 secondi: negli stati dei controlli si misura solo
// lui, subito; il resto della pagina in quello stato è lo stesso degli altri.
import type { Page } from "@playwright/test";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { docCard, docCards, docPanel, expect, openSection } from "../fixtures";

const pagina = (page: Page) => page.getByRole("main");

/** L'anteprima del pannello arrivata */
async function anteprima(page: Page) {
  const preview = docPanel(page).locator("img").first();
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
}

/** Le voci con `Task scuro: T33` nel catalogo, con i passi degli spec di design */
const VOCI: Voce[] = [
  {
    voce: "Una stampa scelta",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti-stampe" });
      await expect(docCards(page)).toHaveCount(28);
      await docCard(page, "relazione.pdf").click();
      await anteprima(page);
      await expect(docPanel(page).getByText("Ristampa così").first()).toBeVisible();
      return [pagina(page)];
    },
  },
  {
    voce: "Una scansione scelta",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await docCard(page, "Bolletta luce").click();
      await anteprima(page);
      await expect(docPanel(page).getByText("Scansionata oggi alle 9.12", { exact: true })).toBeVisible();
      return [pagina(page)];
    },
  },
  {
    voce: "Rinomina con un nome già usato",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await docCard(page, "Bolletta luce").click();
      await anteprima(page);
      const panel = docPanel(page);
      await panel.getByRole("button", { name: "Rinomina", exact: true }).click();
      await panel.getByRole("textbox").fill("Bolletta gas");
      await expect(panel.getByText("C'è già un documento con questo nome", { exact: true })).toBeVisible();
      return [docPanel(page)];
    },
  },
  {
    voce: "Spostare nel Cestino",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await docCard(page, "Bolletta luce").click();
      await anteprima(page);
      await docPanel(page).getByRole("button", { name: "Elimina", exact: true }).click();
      await expect(page.getByText("Spostare nel Cestino?", { exact: true })).toBeVisible();
      return [page.getByRole("alertdialog")];
    },
  },
  {
    voce: "Eliminazione annullabile",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await docCard(page, "Bolletta luce").click();
      await docPanel(page).getByRole("button", { name: "Elimina", exact: true }).click();
      await page.getByRole("button", { name: "Sposta nel Cestino", exact: true }).click();
      await expect(page.getByText("Bolletta luce è nel Cestino", { exact: true })).toBeVisible();
      return [pagina(page).getByRole("status").filter({ hasText: "è nel Cestino" })];
    },
  },
  {
    voce: "Al primo uso",
    apri: async (page) => {
      await openSection(page, "Documenti");
      await expect(pagina(page).getByText("Qui finisce tutto quello che fai con PrintDesk", { exact: true })).toBeVisible();
      return [pagina(page)];
    },
  },
  {
    voce: "Ricerca senza risultati",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await pagina(page).getByRole("button", { name: /^Scansioni\s*\d+$/ }).click();
      await pagina(page).getByRole("searchbox", { name: "Cerca per nome" }).fill("fattura");
      await expect(pagina(page).getByText("Nessun documento con «fattura» nel nome", { exact: true })).toBeVisible();
      return [pagina(page)];
    },
  },
];

provaLeggibilita("documenti", VOCI, pagina);
