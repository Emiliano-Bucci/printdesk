// Aiuti dei test della Fotocopia (T11, tavole cp/fotocopia*.html): il foglio,
// le sue scelte, i pulsanti in fondo e come fermare la copia in stampa.
//
// Il foglio della tavola: a sinistra il disegno (del vetro o
// dell'alimentatore) con il suo testo, a destra «Da dove», «Copie», «Colore»,
// «Prima fammela vedere» e in fondo «Annulla» e «Fai N copie». Con
// l'alimentatore, sopra i pulsanti, la riga dello stato dell'alimentatore: la
// fascia con il suo tono (`data-tone` = "ambra" | "rosso", come la firma di
// Band.tsx in e2e/fascia.spec.ts), neutra quando ci sono i fogli.
import type { Page } from "@playwright/test";
import { copyTile, expect, openApp, zoneWord, type ScenarioName } from "../fixtures";

/** Il foglio Fotocopia */
export const copySheet = (page: Page) => page.getByRole("dialog", { name: "Fotocopia" });
export const copySource = (page: Page, name: "Dal vetro" | "Dall'alimentatore") =>
  copySheet(page).getByRole("group", { name: "Da dove" }).getByRole("button", { name, exact: true });
export const copyColor = (page: Page, name: "A colori" | "Bianco e nero") =>
  copySheet(page).getByRole("group", { name: "Colore" }).getByRole("button", { name, exact: true });
export const fewerCopies = (page: Page) => copySheet(page).getByRole("button", { name: "Una copia in meno" });
export const moreCopies = (page: Page) => copySheet(page).getByRole("button", { name: "Una copia in più" });
/** L'interruttore «Prima fammela vedere» (oggi «Fammela vedere prima») */
export const previewSwitch = (page: Page) => copySheet(page).getByRole("switch", { name: "Prima fammela vedere" });
/** Il pulsante in fondo: "Fai 1 copia", "Fai 2 copie" */
export const makeCopies = (page: Page) => copySheet(page).getByRole("button", { name: /^Fai \d+ copi[ae]$/ });
/** «Annulla» in fondo al foglio, accanto a «Fai N copie» */
export const sheetCancel = (page: Page) => copySheet(page).getByRole("button", { name: "Annulla", exact: true });
/** La X in alto a destra */
export const sheetClose = (page: Page) => copySheet(page).getByRole("button", { name: "Chiudi", exact: true });
/** «Annulla la copia», l'unico modo di fermare la copia in corso */
export const cancelCopy = (page: Page) => copySheet(page).getByRole("button", { name: "Annulla la copia", exact: true });

/** I testi del catalogo (docs/design/catalogo/fotocopia.md) */
export const COPY_TEXT = {
  /** Sotto il disegno del vetro */
  glass: "Foglio sul vetro a faccia in giù, nell'angolo con la freccia. Più fogli? Usa l'alimentatore.",
  /** Sotto il disegno dell'alimentatore */
  feeder: "Fogli a faccia in su nell'alimentatore, fino a 35.",
  /** La riga sotto «Prima fammela vedere» */
  previewLine: "Si apre nell'editor: ritagli, poi stampi",
  /** Durante la copia, accanto ad «Annulla la copia» */
  canClose: "Puoi chiudere: la copia continua.",
  /** A copia finita, sotto «Sono uscite N copie» */
  originalOnGlass: "Il foglio originale è ancora sul vetro.",
} as const;

/** «Sono uscite N copie» a copia finita; con una copia sola anche «È uscita 1 copia» */
export const copiesOut = (copies: number) =>
  copies === 1 ? /^(È uscita|Sono uscite) 1 copia$/ : new RegExp(`^Sono uscite ${copies} copie$`);

/** L'app sulla Scrivania, pronta, con il foglio Fotocopia aperto */
export async function openCopySheet(page: Page, scenario: ScenarioName = "pronta") {
  await openApp(page, { scenario });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await copyTile(page).click();
  await expect(copySheet(page)).toBeVisible();
}

/**
 * Appena finisce la scansione della copia (non prima: hold ferma anche le
 * pagine dello scanner) i lavori di stampa restano fermi dove sono: la copia
 * resta alla copia 1 finché non si chiama holdJobs(page, false).
 */
export async function holdWhenScanned(page: Page) {
  await page.evaluate(() => {
    const timer = setInterval(() => {
      if (window.__e2e.calls.some((c) => c.cmd === "start_scan" && c.doneAt !== undefined)) {
        window.__e2e.hold(true);
        clearInterval(timer);
      }
    }, 5);
  });
}
