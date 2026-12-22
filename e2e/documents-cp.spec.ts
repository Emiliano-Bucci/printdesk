// Documenti nella contro-proposta (T19): tavole design/proposte-ux/cp/documenti*.html
// e catalogo docs/design/catalogo/documenti.md. Elenco per giorni senza
// «Questa settimana», pannello della stampa e della scansione scelta,
// rinomina con il nome già usato, Cestino con la domanda e l'Annulla di 6
// secondi, archivio vuoto, ricerca senza risultati. In fondo la scelta di
// conservazione delle stampe, che resta com'è (T19/INV1).
//
// Gli elementi si cercano per ruolo e testo accessibile. Scenari in
// src/e2e/scenarios/archive.ts: "documenti" (le 24 scansioni di ARCHIVE_24,
// all'ora SCAN_NOW), "documenti-stampe" (più le 4 stampe di PRINTS, all'ora
// PRINTS_NOW), "documenti-spazio" e "pronta" (archivio vuoto).
import type { Page } from "@playwright/test";
import { ARCHIVE_24, PRINTS } from "../src/e2e/scenarios";
import {
  backend,
  docCard,
  docCards,
  docPanel,
  expect,
  goTo,
  openApp,
  openSection,
  SCAN_NOW,
  scanPanelTitle,
  test,
  zoneWord,
} from "./fixtures";

const byName = (name: string) => ARCHIVE_24.find((e) => e.name === name)!;
const RELAZIONE = PRINTS[0].entry;

const main = (page: Page) => page.getByRole("main");
const search = (page: Page) => main(page).getByRole("searchbox", { name: "Cerca per nome" });
/** Un filtro con il suo conteggio: «Tutti 24», con o senza spazio prima del numero */
const chip = (page: Page, label: string) => main(page).getByRole("button", { name: new RegExp(`^${label}\\s*\\d+$`) });
const panelButton = (page: Page, name: string) => docPanel(page).getByRole("button", { name, exact: true });
/** La domanda prima del Cestino: dialog o alertdialog */
const trashQuestion = (page: Page) =>
  page
    .getByRole("alertdialog", { name: "Spostare nel Cestino?" })
    .or(page.getByRole("dialog", { name: "Spostare nel Cestino?" }));

/** Tutte le miniature dell'elenco arrivate e disegnate */
async function expectThumbnails(page: Page, n: number) {
  const imgs = main(page).getByRole("listitem").locator("img");
  await expect(imgs).toHaveCount(n);
  await expect
    .poll(() => imgs.evaluateAll((all: HTMLImageElement[]) => all.every((img) => img.complete && img.naturalWidth > 0)))
    .toBe(true);
}

/** L'anteprima del pannello arrivata e disegnata */
async function expectPanelPreview(page: Page) {
  await expect(docPanel(page).locator("img").first()).toBeVisible();
  await expect
    .poll(() => docPanel(page).locator("img").first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);
}

// T19/AC1
test("documenti: elenco", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti-stampe" });
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length + PRINTS.length);

  await expect(main(page).getByRole("heading", { name: "Documenti", exact: true })).toBeVisible();
  await expect(search(page)).toBeVisible();
  await expect(chip(page, "Tutti")).toHaveText(/^Tutti\s*28$/);
  await expect(chip(page, "Scansioni")).toHaveText(/^Scansioni\s*24$/);
  await expect(chip(page, "Stampe")).toHaveText(/^Stampe\s*4$/);
  // Il filtro «Questa settimana» non c'è più: lo fanno i gruppi per giorno
  await expect(main(page).getByRole("button", { name: /Questa settimana/ })).toHaveCount(0);
  await expect(main(page).getByText(/Questa settimana/)).toHaveCount(0);

  // I gruppi per giorno: Oggi, Ieri, poi le date, ognuno con i suoi fogli
  const group = (name: string | RegExp) => main(page).getByRole("region", { name, exact: typeof name === "string" });
  await expect(main(page).getByRole("heading", { name: "Oggi", exact: true })).toBeVisible();
  await expect(main(page).getByRole("heading", { name: "Ieri", exact: true })).toBeVisible();
  // Oggi: relazione.pdf e tre scansioni; ieri: quattro scansioni e modulo-firmato.pdf
  await expect(group("Oggi").getByRole("listitem")).toHaveCount(4);
  await expect(group("Ieri").getByRole("listitem")).toHaveCount(5);
  // Sabato 13 dicembre una scansione; l'11 dicembre due scansioni e una stampa
  await expect(group(/\b13 dicembre\b/).getByRole("listitem")).toHaveCount(1);
  await expect(group(/\b11 dicembre\b/).getByRole("listitem")).toHaveCount(3);
  // Anche le più vecchie hanno il loro giorno, non un gruppo «Prima»
  await expect(group(/\b2 settembre\b/).getByRole("listitem")).toHaveCount(1);
  await expect(main(page).getByRole("heading", { name: /^(Questa settimana|Prima)$/ })).toHaveCount(0);
  await expectThumbnails(page, ARCHIVE_24.length + PRINTS.length);

  // In fondo lo spazio delle copie delle stampe, con «Tienile per»
  await expect(main(page).getByText(/Copie delle stampe:\s*\d+(,\d+)?\s*MB/)).toBeVisible();
  await expect(main(page).getByText("Tienile per", { exact: true })).toBeVisible();
});

// T19/AC2
test("documenti: stampa scelta", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti-stampe" });
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length + PRINTS.length);
  await docCard(page, "relazione.pdf").click();
  const panel = docPanel(page);

  await expectPanelPreview(page);
  await expect(panel.getByText("relazione.pdf", { exact: true }).first()).toBeVisible();
  await expect(panel.getByText("Stampata oggi alle 10.40", { exact: true })).toBeVisible();
  // Le impostazioni usate, una riga ciascuna
  for (const label of ["Copie", "Pagine", "Colore", "Carta", "Margini", "Fronte e retro"]) {
    await expect(panel.getByText(label, { exact: true }), label).toBeVisible();
  }
  for (const value of ["A colori", "A4, comune", "Normali"]) {
    await expect(panel.getByText(value, { exact: true }), value).toBeVisible();
  }
  await expect(
    panel.getByText("Ne ho tenuto una copia: la ristampi anche se sposti o cancelli il file originale.", { exact: true }),
  ).toBeVisible();

  for (const name of ["Ristampa così", "Cambia e stampa", "Condividi", "Mostra nel Finder", "Elimina"]) {
    await expect(panelButton(page, name), name).toBeEnabled();
  }
  await panelButton(page, "Mostra nel Finder").click();
  await expect.poll(() => backend(page, "revealed")).toEqual([RELAZIONE.id]);
});

// T19/AC3
test("documenti: scansione scelta", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length);
  const luce = byName("Bolletta luce");
  await docCard(page, "Bolletta luce").click();
  const panel = docPanel(page);

  await expectPanelPreview(page);
  await expect(panel.getByText("Bolletta luce", { exact: true }).first()).toBeVisible();
  await expect(panel.getByText("Scansionata oggi alle 9.12", { exact: true })).toBeVisible();
  // I suoi dati: due pagine PDF a colori, 300 dpi, 842 KB
  for (const [label, value] of [
    ["Formato", "PDF"],
    ["Pagine", "2"],
    ["Qualità", "300 dpi"],
    ["Colore", "A colori"],
    ["Dimensione", "842 KB"],
  ]) {
    await expect(panel.getByText(label, { exact: true }), label).toBeVisible();
    await expect(panel.getByText(value, { exact: true }).first(), value).toBeVisible();
  }

  for (const name of ["Apri", "Stampa", "Condividi", "Mostra nel Finder", "Elimina"]) {
    await expect(panelButton(page, name), name).toBeEnabled();
  }
  // Niente dei comandi di una stampa
  await expect(panel.getByRole("button", { name: /Ristampa|Cambia e stampa/ })).toHaveCount(0);

  await panelButton(page, "Condividi").click();
  await expect.poll(() => backend(page, "shared").then((s) => s.map((x) => ("id" in x ? x.id : x.cmd)))).toEqual([luce.id]);
  await panelButton(page, "Mostra nel Finder").click();
  await expect.poll(() => backend(page, "revealed")).toEqual([luce.id]);
});

// T19/AC4
test("documenti: rinomina", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length);
  const luce = byName("Bolletta luce");
  await docCard(page, "Bolletta luce").click();
  const panel = docPanel(page);
  await expect(panel.getByText("Bolletta luce", { exact: true }).first()).toBeVisible();

  await panelButton(page, "Rinomina").click();
  const field = panel.getByRole("textbox");
  await expect(field).toHaveCount(1);
  await expect(field).toHaveValue("Bolletta luce");
  await field.fill("Bolletta gas");

  // Il nome è già usato: il campo in errore, con il messaggio, Annulla e Rinomina spento
  await expect(panel.getByText("C'è già un documento con questo nome", { exact: true })).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(panelButton(page, "Annulla")).toBeVisible();
  await expect(panelButton(page, "Rinomina")).toBeVisible();
  await expect(panelButton(page, "Rinomina")).toBeDisabled();
  expect((await backend(page, "calls")).filter((c) => c.cmd === "rename_document")).toEqual([]);

  // Annulla chiude il campo e il nome resta
  await panelButton(page, "Annulla").click();
  await expect(panel.getByRole("textbox")).toHaveCount(0);
  await expect(panel.getByText("Bolletta luce", { exact: true }).first()).toBeVisible();
  expect((await backend(page, "archive")).find((e) => e.id === luce.id)).toEqual(luce);
});

// T19/AC5: l'Annulla di 6 secondi con l'orologio finto, senza aspettarli davvero
test("documenti: cestino annullabile", async ({ page }) => {
  await page.clock.install({ time: SCAN_NOW });
  await openApp(page, { scenario: "documenti" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Documenti");
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length);
  const luce = byName("Bolletta luce");
  const notice = page.getByText("Bolletta luce è nel Cestino", { exact: true });
  const undo = page.getByRole("button", { name: "Annulla", exact: true });

  // La domanda: Annulla la chiude senza toccare il documento
  await docCard(page, "Bolletta luce").click();
  await panelButton(page, "Elimina").click();
  await expect(trashQuestion(page)).toBeVisible();
  await expect(trashQuestion(page).getByRole("button", { name: "Annulla", exact: true })).toBeVisible();
  await trashQuestion(page).getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(trashQuestion(page)).toHaveCount(0);
  await expect(docCard(page, "Bolletta luce")).toHaveCount(1);
  expect(await backend(page, "trashed")).toEqual([]);

  // Sposta nel Cestino: il documento sparisce e in basso l'avviso con Annulla, che lo rimette
  await panelButton(page, "Elimina").click();
  await trashQuestion(page).getByRole("button", { name: "Sposta nel Cestino", exact: true }).click();
  await expect(trashQuestion(page)).toHaveCount(0);
  await expect(docCard(page, "Bolletta luce")).toHaveCount(0);
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length - 1);
  await expect(notice).toBeVisible();
  // In basso nella finestra
  const box = await notice.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThan(720 / 2);
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(notice).toHaveCount(0);
  await expect(docCard(page, "Bolletta luce")).toHaveCount(1);
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length);
  expect(await backend(page, "trashed")).toEqual([]);

  // Senza Annulla, dopo 6 secondi va nel Cestino del Mac e l'avviso se ne va
  await docCard(page, "Bolletta luce").click();
  await panelButton(page, "Elimina").click();
  await trashQuestion(page).getByRole("button", { name: "Sposta nel Cestino", exact: true }).click();
  await expect(notice).toBeVisible();
  expect(await backend(page, "trashed")).toEqual([]);
  await page.clock.runFor(6_000);
  await expect.poll(() => backend(page, "trashed")).toEqual([luce.id]);
  await expect(notice).toHaveCount(0);
  await expect(docCard(page, "Bolletta luce")).toHaveCount(0);
});

// T19/AC6
test("documenti: vuoti", async ({ page }) => {
  await openSection(page, "Documenti");
  await expect(main(page).getByText("Qui finisce tutto quello che fai con PrintDesk", { exact: true })).toBeVisible();
  // Il pulsante dello stato vuoto di Documenti, non il riquadro della Scrivania
  // (quello lo cercano solo gli aiuti della Scrivania, src/lib/aiuti.test.ts)
  await expect(main(page).getByRole("button", { name: /^Stampa un\sfile$/ })).toBeVisible();
  const scan = main(page).getByRole("button", { name: "Scansiona un foglio", exact: true });
  await expect(scan).toBeVisible();
  // Niente ricerca, filtri o pannello finché l'archivio è vuoto
  await expect(search(page)).toHaveCount(0);
  await expect(chip(page, "Tutti")).toHaveCount(0);
  await expect(docPanel(page)).toHaveCount(0);
  await expect(docCards(page)).toHaveCount(0);

  await scan.click();
  await expect(scanPanelTitle(page)).toBeVisible();
});

// T19/AC7
test("documenti: nessun risultato", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length);
  await chip(page, "Scansioni").click();
  await search(page).fill("fattura");

  await expect(docCards(page)).toHaveCount(0);
  await expect(main(page).getByText("Nessun documento con «fattura» nel nome", { exact: true })).toBeVisible();
  const all = main(page).getByRole("button", { name: "Cerca in Tutti", exact: true });
  await expect(all).toBeVisible();

  // Passa a Tutti con lo stesso testo
  await all.click();
  await expect(chip(page, "Tutti")).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, "Scansioni")).toHaveAttribute("aria-pressed", "false");
  await expect(search(page)).toHaveValue("fattura");
  await expect(main(page).getByText("Nessun documento con «fattura» nel nome", { exact: true })).toBeVisible();
});

// T19/INV1: 30 giorni, 90 giorni e Sempre, con la pulizia alla scelta e all'apertura
test("documenti: conservazione invariata", async ({ page }) => {
  const KEEP_KEY = "printdesk.keepPrints";
  const keep = main(page).getByLabel(/^Tien(i le stampe|ile) per/);
  const pruneArgs = () =>
    backend(page, "calls").then((calls) => calls.filter((c) => c.cmd === "prune_prints").map((c) => c.args));
  const stored = () => page.evaluate((k) => localStorage.getItem(k), KEEP_KEY);
  const card = (name: string) => docCards(page).filter({ hasText: name });

  await openSection(page, "Documenti", { scenario: "documenti-spazio" });
  await expect(docCards(page)).toHaveCount(4);
  // Senza una scelta salvata vale «Sempre», e nessuna pulizia
  await expect(keep.locator("option")).toHaveText(["30 giorni", "90 giorni", "Sempre"]);
  await expect(keep.locator("option:checked")).toHaveText("Sempre");
  expect(await pruneArgs()).toEqual([]);

  // 30 giorni toglie le stampe più vecchie e si salva
  await keep.selectOption({ label: "30 giorni" });
  await expect.poll(pruneArgs).toEqual([{ olderThanDays: 30 }]);
  await expect(docCards(page)).toHaveCount(2);
  await expect(card("ricevuta-recente")).toHaveCount(1);
  await expect(card("Atto notarile")).toHaveCount(1);
  await expect.poll(stored).toBe("30");

  // Sempre toglie la scelta salvata, senza pulire
  await keep.selectOption({ label: "Sempre" });
  await expect(keep.locator("option:checked")).toHaveText("Sempre");
  await expect.poll(stored).toBeNull();
  expect(await pruneArgs()).toEqual([{ olderThanDays: 30 }]);

  // Con 90 salvato, all'apertura la pulizia parte prima di list_documents
  await page.evaluate((k) => localStorage.setItem(k, "90"), KEEP_KEY);
  await page.reload();
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Documenti");
  await expect(keep.locator("option:checked")).toHaveText("90 giorni");
  await expect.poll(pruneArgs).toEqual([{ olderThanDays: 90 }]);
  const cmds = (await backend(page, "calls")).map((c) => c.cmd);
  expect(cmds.indexOf("prune_prints")).toBeGreaterThanOrEqual(0);
  expect(cmds.indexOf("prune_prints")).toBeLessThan(cmds.indexOf("list_documents"));
});
