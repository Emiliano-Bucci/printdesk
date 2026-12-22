// T7: la Scrivania della contro-proposta (design/proposte-ux/cp/scrivania.html,
// scrivania-primouso.html, scrivania-trascina.html; catalogo
// docs/design/catalogo/scrivania.md). Le tre azioni in alto (la zona
// «Stampa un file» con «Scegli un file ⌘O», accanto Fotocopia e Scansiona), i
// Recenti fino a cinque, il riquadro del primo uso e la zona di rilascio che
// copre la pagina mentre si trascina un file.
//
// Gli elementi si cercano per ruolo e testo accessibile dentro il `main`
// «Scrivania» (T6), mai per classi o struttura.
//
// Scenari (src/e2e/scenarios/archive.ts): "documenti-stampe" (le 24
// scansioni di "documenti" più le 4 stampe, alle 11.00 del 15 dicembre 2026,
// PRINTS_NOW) per i recenti e il trascinamento; "pronta" (archivio vuoto) per
// il primo uso.
import type { Locator, Page } from "@playwright/test";
import { PRINTS_NOW } from "../src/e2e/scenarios";
import { chooseFiles, desk, editorTitle, expect, goTo, holdJobs, makePdf, navItem, openApp, printButton, test, zoneWord } from "./fixtures";
import { firstSheetWaiting } from "./aiuti/stampa";

const PRINTING = "Non durante una stampa";

const recents = (page: Page) => desk(page).getByRole("region", { name: "Recenti" });
const recentItems = (page: Page) => recents(page).getByRole("listitem");
/** «Tutti i documenti»: un pulsante o un collegamento, porta a Documenti */
const allDocuments = (page: Page) =>
  recents(page)
    .getByRole("button", { name: "Tutti i documenti" })
    .or(recents(page).getByRole("link", { name: "Tutti i documenti" }));
const reprintIn = (item: Locator) => item.getByRole("button", { name: /^Ristampa così/ });
const editAndPrintIn = (item: Locator) => item.getByRole("button", { name: /^Modifica e stampa/ });

/**
 * Quanto si vede davvero un elemento: la sua opacità per quella di tutti i
 * genitori. `toBeVisible` di Playwright non guarda l'opacità, e un pulsante a
 * opacità 0 per l'utente non c'è.
 */
const shownOpacity = (locator: Locator) =>
  locator.evaluate((el) => {
    let opacity = 1;
    for (let node: Element | null = el; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
    return opacity;
  });

async function expectShown(locator: Locator) {
  await expect(locator).toBeVisible();
  await expect.poll(() => shownOpacity(locator)).toBe(1);
}

/** La Scrivania con le stampe in archivio, la stampante pronta e l'orologio all'ora dello scenario */
async function openDesk(page: Page) {
  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta");
}

/** Un file trascinato sopra la finestra, senza lasciarlo: dragenter e dragover con il file */
async function dragOver(page: Page, name: string) {
  const bytes = [...makePdf(3)];
  await page.evaluate(
    ({ name, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
      const target = document.querySelector("main") ?? document.body;
      for (const type of ["dragenter", "dragover"]) {
        target.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
      }
      (window as unknown as { __drag: DataTransfer }).__drag = data;
    },
    { name, bytes },
  );
}

/** Il file esce dalla finestra senza essere lasciato */
async function dragLeave(page: Page) {
  await page.evaluate(() => {
    const data = (window as unknown as { __drag: DataTransfer }).__drag;
    const target = document.querySelector("main") ?? document.body;
    target.dispatchEvent(new DragEvent("dragleave", { dataTransfer: data, bubbles: true, cancelable: true }));
  });
}

test("scrivania: le tre azioni", async ({ page }) => {
  await openDesk(page);
  const main = desk(page);
  await expect(main).toBeVisible();

  // Stampa un file: il titolo, il testo per trascinare e il pulsante con la scorciatoia
  const printTitle = main.getByRole("heading", { name: "Stampa un file", exact: true });
  await expect(printTitle).toBeVisible();
  await expect(main.getByText("Trascina qui un PDF o una foto. Si apre l'anteprima, pronta da stampare.", { exact: true })).toBeVisible();
  const choose = main.getByRole("button", { name: /^Scegli un file/ });
  await expect(choose).toBeVisible();
  await expect(choose).toContainText("⌘O");
  await expect(choose).toHaveAttribute("aria-keyshortcuts", "Meta+O");

  // Fotocopia e Scansiona, con il loro sottotitolo
  const copy = main.getByRole("button", { name: /^Fotocopia/ });
  const scan = main.getByRole("button", { name: /^Scansiona/ });
  await expect(copy).toBeVisible();
  await expect(copy).toContainText("Dal vetro o dall'alimentatore");
  await expect(scan).toBeVisible();
  await expect(scan).toContainText("In PDF o JPG, anche più pagine");

  // Accanto alla zona Stampa un file, una sopra l'altra
  const zoneRight = Math.max(...[(await printTitle.boundingBox())!, (await choose.boundingBox())!].map((b) => b.x + b.width));
  const copyBox = (await copy.boundingBox())!;
  const scanBox = (await scan.boundingBox())!;
  expect(copyBox.x).toBeGreaterThan(zoneRight);
  expect(scanBox.x).toBeGreaterThan(zoneRight);
  expect(Math.abs(scanBox.x - copyBox.x)).toBeLessThanOrEqual(1);
  expect(scanBox.y).toBeGreaterThanOrEqual(copyBox.y + copyBox.height);

  // Via il titolo di oggi e i testi vecchi dei riquadri
  await expect(main.getByText(/Cosa facciamo/)).toHaveCount(0);
  await expect(main.getByText("PDF o foto, anche trascinati qui")).toHaveCount(0);
  await expect(main.getByText("Copie dal vetro o dall'alimentatore")).toHaveCount(0);

  // Scegli un file apre la scelta del file
  const chooser = page.waitForEvent("filechooser");
  await choose.click();
  await chooser;
});

test("scrivania: recenti", async ({ page }) => {
  await openDesk(page);
  const section = recents(page);
  await expect(section.getByRole("heading", { name: "Recenti", exact: true })).toBeVisible();
  await expect(allDocuments(page)).toBeVisible();

  // Cinque documenti, scansioni e stampe insieme dalla più recente
  const items = recentItems(page);
  await expect(items).toHaveCount(5);
  await expect(items.nth(0)).toContainText("relazione.pdf");
  await expect(items.nth(1)).toContainText("Scansione");
  await expect(items.nth(2)).toContainText("Bolletta luce");
  await expect(items.nth(3)).toContainText("Modulo iscrizione");
  await expect(items.nth(4)).toContainText("Ricetta nonna");

  // Nome e due righe di dettaglio: la stampa dice pagine e copie, poi quando
  const relazione = items.nth(0);
  await expect(relazione.getByText("3 pagine, 2 copie", { exact: true })).toBeVisible();
  await expect(relazione.getByText("oggi alle 10.40", { exact: true })).toBeVisible();
  // La scansione dice pagine e formato, poi quando
  await expect(items.nth(2).getByText("2 pagine, PDF", { exact: true })).toBeVisible();
  await expect(items.nth(2).getByText(/^oggi alle 0?9\.12$/)).toBeVisible();
  await expect(items.nth(4).getByText("ieri", { exact: true })).toBeVisible();
  // Via la riga di oggi
  await expect(section.getByText(/^Stampa · /)).toHaveCount(0);

  // La stampa scelta con un clic: Ristampa così e Modifica e stampa, accesi
  await page.mouse.move(0, 0);
  await relazione.getByText("relazione.pdf", { exact: true }).click();
  await expectShown(reprintIn(relazione));
  await expectShown(editAndPrintIn(relazione));
  await expect(reprintIn(relazione)).toBeEnabled();
  await expect(editAndPrintIn(relazione)).toBeEnabled();

  // Scelta col fuoco da tastiera: da Tutti i documenti, Tab entra nei recenti e la stampa mostra i due pulsanti
  await page.mouse.move(0, 0);
  await allDocuments(page).focus();
  await page.keyboard.press("Tab");
  await expect.poll(() => relazione.evaluate((li) => li.contains(document.activeElement))).toBe(true);
  await expectShown(reprintIn(relazione));
  await expectShown(editAndPrintIn(relazione));

  // Tutti i documenti porta a Documenti
  await allDocuments(page).click();
  await expect(navItem(page, "Documenti")).toHaveAttribute("aria-current", "page");
});

test("scrivania: recenti, spenti durante una stampa con il motivo", async ({ page }) => {
  await openDesk(page);
  await expect(recentItems(page)).toHaveCount(5);
  // Un altro file: la sua stampa non si confonde con relazione.pdf
  await chooseFiles(page, { name: "volantino.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
  await expect(editorTitle(page, "volantino.pdf")).toBeVisible();
  await expect(printButton(page)).toBeEnabled({ timeout: 10_000 });
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstSheetWaiting(page)).toBeVisible({ timeout: 10_000 });

  // Dall'editor alla Scrivania: la stampa continua
  await goTo(page, "Scrivania");
  const relazione = recentItems(page).filter({ hasText: "relazione.pdf" });
  await expect(relazione).toHaveCount(1);
  await page.mouse.move(0, 0);
  await relazione.getByText("relazione.pdf", { exact: true }).click();
  for (const button of [reprintIn(relazione), editAndPrintIn(relazione)]) {
    await expectShown(button);
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription(new RegExp(PRINTING));
  }

  // Finita la stampa, si accendono
  await holdJobs(page, false);
  await expect(reprintIn(relazione)).toBeEnabled({ timeout: 20_000 });
  await expect(editAndPrintIn(relazione)).toBeEnabled();
});

test("scrivania: primo uso", async ({ page }) => {
  await openApp(page, { scenario: "pronta" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  const main = desk(page);

  await expect(main.getByText("Qui ritrovi quello che stampi e scansioni", { exact: true })).toBeVisible();
  await expect(main.getByText("Le stampe si ristampano con un clic, uguali, anche se sposti il file originale.", { exact: true })).toBeVisible();
  // Niente «Tutti i documenti» finché l'archivio è vuoto, e niente da ristampare
  await expect(main.getByRole("button", { name: "Tutti i documenti" })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Tutti i documenti" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: /^Ristampa così/ })).toHaveCount(0);
  // Le tre azioni restano
  await expect(main.getByRole("heading", { name: "Stampa un file", exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: /^Fotocopia/ })).toBeVisible();
  await expect(main.getByRole("button", { name: /^Scansiona/ })).toBeVisible();
});

test("scrivania: trascinamento", async ({ page }) => {
  await openDesk(page);
  const main = desk(page);
  const copy = main.getByRole("button", { name: /^Fotocopia/ });
  const scan = main.getByRole("button", { name: /^Scansiona/ });
  await expect(copy).toBeVisible();
  // I punti della pagina che la zona di rilascio deve coprire: Fotocopia, Scansiona e il primo recente
  const centers = [];
  for (const target of [copy, scan, recentItems(page).first()]) {
    const b = (await target.boundingBox())!;
    centers.push({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  }
  const mainBox = (await main.boundingBox())!;

  await dragOver(page, "relazione.pdf");
  const title = page.getByText("Lascia qui relazione.pdf", { exact: true });
  await expect(title).toBeVisible();
  await expect(page.getByText("Si apre con l'anteprima, pronta da stampare.", { exact: true })).toBeVisible();

  // La zona di rilascio copre la pagina: è il contenitore più grande del
  // titolo che non contiene Fotocopia, e un clic su Fotocopia, Scansiona o un
  // recente arriverebbe a lei
  const cover = await title.evaluate((el, points) => {
    const copy = [...document.querySelectorAll("main button")].find((b) => b.textContent?.trim().startsWith("Fotocopia"));
    let zone: Element = el;
    while (zone.parentElement && !(copy && zone.parentElement.contains(copy))) zone = zone.parentElement;
    const r = zone.getBoundingClientRect();
    return {
      width: r.width,
      height: r.height,
      hits: points.map(({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return !!hit && zone.contains(hit);
      }),
    };
  }, centers);
  expect(cover.hits).toEqual([true, true, true]);
  expect(cover.width).toBeGreaterThanOrEqual(mainBox.width * 0.85);
  expect(cover.height).toBeGreaterThanOrEqual(mainBox.height * 0.85);

  // Il file esce dalla finestra: la zona se ne va
  await dragLeave(page);
  await expect(title).toHaveCount(0);
  await expect(copy).toBeVisible();
});
