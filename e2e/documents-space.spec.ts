// Documenti (lotto 5, T2): in fondo all'elenco la riga dello spazio delle
// copie delle stampe e la scelta `Tieni le stampe per…`, che toglie le stampe
// vecchie (prune_prints) alla scelta e a ogni apertura dell'app.
import type { Page } from "@playwright/test";
import {
  backend,
  docCards,
  expect,
  goTo,
  openSection,
  test,
  zoneWord,
} from "./fixtures";

const KEEP_KEY = "printdesk.keepPrints";

const main = (page: Page) => page.getByRole("main");
/** La riga dei messaggi (MessageLine): l'unico `status` dentro main */
const messageLine = (page: Page) => main(page).getByRole("status");
/** La scelta `Tieni le stampe per…` */
const keepSelect = (page: Page) => main(page).getByLabel("Tieni le stampe per…");
/** La voce scelta ora nella scelta */
const keepChoice = (page: Page) => keepSelect(page).locator("option:checked");
/** La riga dello spazio, con qualunque testo */
const spaceLine = (page: Page) => main(page).getByText(/^(Le copie delle stampe occupano .+|Nessuna copia di stampa salvata)$/);
const spaceText = (page: Page, text: string) => main(page).getByText(text, { exact: true });

/** I comandi arrivati al finto backend, nell'ordine */
const commands = (page: Page) => backend(page, "calls").then((calls) => calls.map((c) => c.cmd));
/** Gli argomenti di ogni prune_prints, nell'ordine */
const pruneArgs = (page: Page) =>
  backend(page, "calls").then((calls) => calls.filter((c) => c.cmd === "prune_prints").map((c) => c.args));
const storedKeep = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEEP_KEY);

/** Una scheda dell'elenco, dal nome del documento */
const card = (page: Page, name: string) => docCards(page).filter({ hasText: name });

/** Salva la scelta prima dell'avvio dell'app, come da un avvio precedente */
const saveKeepBeforeStart = (page: Page, value: string) =>
  page.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: KEEP_KEY, value });

test("spazio-occupato: in fondo all'elenco «Le copie delle stampe occupano 3 MB»", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti-spazio" });
  await expect(docCards(page)).toHaveCount(4);
  const line = spaceText(page, "Le copie delle stampe occupano 3 MB");
  await expect(line).toBeVisible();
  // Non è una riga di stato: l'unico status dentro main resta MessageLine
  await expect(messageLine(page)).toHaveCount(1);
  await expect(messageLine(page)).not.toContainText("Le copie delle stampe");
  // In fondo all'elenco: sotto l'ultima scheda, sopra la riga dei messaggi
  const lineBox = await line.boundingBox();
  const lastCard = await docCards(page).last().boundingBox();
  const status = await messageLine(page).boundingBox();
  expect(lineBox && lastCard && status).toBeTruthy();
  if (!lineBox || !lastCard || !status) return;
  expect(lineBox.y).toBeGreaterThanOrEqual(lastCard.y + lastCard.height);
  expect(lineBox.y + lineBox.height).toBeLessThanOrEqual(status.y);
});

test("pulizia-alla-scelta: «30 giorni» toglie le stampe più vecchie, aggiorna lo spazio e si salva", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti-spazio" });
  await expect(docCards(page)).toHaveCount(4);
  await expect(spaceText(page, "Le copie delle stampe occupano 3 MB")).toBeVisible();

  await keepSelect(page).selectOption({ label: "30 giorni" });

  await expect.poll(() => pruneArgs(page)).toEqual([{ olderThanDays: 30 }]);
  await expect(docCards(page)).toHaveCount(2);
  await expect(card(page, "ricevuta-recente")).toHaveCount(1);
  await expect(card(page, "Atto notarile")).toHaveCount(1);
  await expect(card(page, "biglietto-concerto")).toHaveCount(0);
  await expect(card(page, "vecchio-modulo")).toHaveCount(0);
  await expect(spaceText(page, "Le copie delle stampe occupano 1 MB")).toBeVisible();
  await expect(keepChoice(page)).toHaveText("30 giorni");
  await expect.poll(() => storedKeep(page)).toBe("30");
  expect(await backend(page, "archive")).toHaveLength(2);
});

test("pulizia-all-apertura: con 90 salvato prune_prints parte prima di list_documents", async ({ page }) => {
  await saveKeepBeforeStart(page, "90");
  await openSection(page, "Documenti", { scenario: "documenti-spazio" });
  await expect(docCards(page)).toHaveCount(3);
  await expect(card(page, "vecchio-modulo")).toHaveCount(0);
  await expect(card(page, "biglietto-concerto")).toHaveCount(1);
  await expect(keepChoice(page)).toHaveText("90 giorni");

  expect(await pruneArgs(page)).toEqual([{ olderThanDays: 90 }]);
  const cmds = await commands(page);
  const firstPrune = cmds.indexOf("prune_prints");
  const firstList = cmds.indexOf("list_documents");
  expect(firstPrune, "prune_prints chiamato").toBeGreaterThanOrEqual(0);
  expect(firstList, "list_documents chiamato").toBeGreaterThanOrEqual(0);
  expect(firstPrune, `ordine dei comandi: ${cmds.join(", ")}`).toBeLessThan(firstList);
  await expect(spaceText(page, "Le copie delle stampe occupano 2 MB")).toBeVisible();
});

test("sempre-non-pulisce: senza una scelta salvata vale «Sempre» e prune_prints non parte", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti-spazio" });
  await expect(docCards(page)).toHaveCount(4);
  await expect(keepChoice(page)).toHaveText("Sempre");
  await expect(spaceText(page, "Le copie delle stampe occupano 3 MB")).toBeVisible();
  // Le voci della scelta, nell'ordine
  await expect(keepSelect(page).locator("option")).toHaveText(["30 giorni", "90 giorni", "Sempre"]);
  // Un giro in un'altra pagina e ritorno: ancora nessuna pulizia
  await goTo(page, "Scrivania");
  await goTo(page, "Documenti");
  await expect(docCards(page)).toHaveCount(4);
  expect(await commands(page)).not.toContain("prune_prints");
  expect(await storedKeep(page)).toBeNull();
});

test("pulizia-errore: se prune_prints fallisce lo dice la riga dei messaggi e l'elenco resta", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti-spazio-pulizia-errore" });
  await expect(docCards(page)).toHaveCount(4);
  await expect(keepSelect(page)).toBeEnabled();

  await keepSelect(page).selectOption({ label: "30 giorni" });

  await expect.poll(() => pruneArgs(page)).toEqual([{ olderThanDays: 30 }]);
  await expect(messageLine(page)).toHaveText(/^Non ho tolto le stampe vecchie/);
  await expect(docCards(page)).toHaveCount(4);
  for (const name of ["ricevuta-recente", "biglietto-concerto", "vecchio-modulo", "Atto notarile"]) {
    await expect(card(page, name)).toHaveCount(1);
  }
  await expect(spaceText(page, "Le copie delle stampe occupano 3 MB")).toBeVisible();
});

test("scelta-spenta-durante-la-pulizia: mentre prune_prints è in corso la scelta è spenta", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti-spazio-pulizia-ferma" });
  await expect(docCards(page)).toHaveCount(4);
  await expect(keepSelect(page)).toBeEnabled();

  await keepSelect(page).selectOption({ label: "30 giorni" });

  await expect.poll(() => pruneArgs(page)).toEqual([{ olderThanDays: 30 }]);
  await expect(keepSelect(page)).toBeDisabled();
  // Ancora in sospeso: l'elenco non è cambiato e la scelta resta spenta
  await expect(docCards(page)).toHaveCount(4);
  await expect(keepSelect(page)).toBeDisabled();

  await page.evaluate(() => {
    window.__e2e.pruneHeld = false;
  });
  await expect(docCards(page)).toHaveCount(2);
  await expect(keepSelect(page)).toBeEnabled();
});

test("spazio-errore: se archive_usage fallisce la riga dello spazio non c'è e la scelta si usa", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti-spazio-spazio-errore" });
  await expect(docCards(page)).toHaveCount(4);
  await expect.poll(() => commands(page)).toContain("archive_usage");
  await expect(keepSelect(page)).toBeVisible();
  await expect(keepSelect(page)).toBeEnabled();
  await expect(spaceLine(page)).toHaveCount(0);
  // Nessun messaggio d'errore: la riga dei messaggi dice dove stanno i documenti
  await expect(messageLine(page)).toHaveText("Le scansioni restano solo su questo Mac, nella cartella di PrintDesk.");

  await keepSelect(page).selectOption({ label: "30 giorni" });
  await expect.poll(() => pruneArgs(page)).toEqual([{ olderThanDays: 30 }]);
  await expect(docCards(page)).toHaveCount(2);
  await expect(spaceLine(page)).toHaveCount(0);
  await expect(messageLine(page)).toHaveText("Le scansioni restano solo su questo Mac, nella cartella di PrintDesk.");
});

test("scelta-sempre-e-riavvio: «Sempre» toglie la scelta salvata, e dopo un riavvio con 90 si vede «90 giorni»", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti-spazio" });
  await expect(docCards(page)).toHaveCount(4);
  await expect(keepChoice(page)).toHaveText("Sempre");

  await keepSelect(page).selectOption({ label: "30 giorni" });
  await expect.poll(() => pruneArgs(page)).toEqual([{ olderThanDays: 30 }]);
  await expect(docCards(page)).toHaveCount(2);
  await expect.poll(() => storedKeep(page)).toBe("30");

  await keepSelect(page).selectOption({ label: "Sempre" });
  await expect(keepChoice(page)).toHaveText("Sempre");
  await expect.poll(() => storedKeep(page)).toBeNull();
  // Nessuna pulizia in più per «Sempre»
  expect(await pruneArgs(page)).toEqual([{ olderThanDays: 30 }]);
  // Dopo la pulizia l'elenco ha solo la stampa recente e la scansione
  await expect(docCards(page)).toHaveCount(2);

  // Un avvio nuovo con «90 giorni» salvato
  await page.evaluate((k) => localStorage.setItem(k, "90"), KEEP_KEY);
  await page.reload();
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await goTo(page, "Documenti");
  await expect(keepChoice(page)).toHaveText("90 giorni");
  await expect.poll(() => pruneArgs(page)).toEqual([{ olderThanDays: 90 }]);
});
