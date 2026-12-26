// Eliminare un documento dal foglio aperto e dai Recenti (T30 di docs/plans/barra-foglio.md).
import type { Page } from "@playwright/test";
import { barButton, composeInput, composePanel, expectDrawn, holdCommand, menuAction, openCompose, PHOTO, sheetBar, theSheet } from "./aiuti/componi";
import { backend, docCard, docPanel, expect, holdJobs, openApp, test } from "./fixtures";

const question = (page: Page) => page.getByRole("alertdialog", { name: "Spostare nel Cestino?" });
const recents = (page: Page) => page.getByRole("region", { name: "Recenti" });
const notice = (page: Page) => page.getByRole("status").filter({ hasText: "è nel Cestino" });
const callsOf = async (page: Page, cmd: string) => (await backend(page, "calls")).filter((c) => c.cmd === cmd);

async function openWithPhoto(page: Page) {
  await openCompose(page);
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
}

test("elimina: foglio nuovo, non c'è ancora niente", async ({ page }) => {
  await openCompose(page);
  await expect(barButton(page, "Elimina")).toBeDisabled();
  await expect(barButton(page, "Elimina")).toHaveAttribute("title", "Non c'è ancora niente da eliminare");
});

test("elimina: dal foglio, chiede; con il no non cambia niente, con il sì va nel Cestino e non ricompare", async ({ page }) => {
  await openWithPhoto(page);
  await barButton(page, "Elimina").click();
  await expect(question(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
  await expect(barButton(page, "Elimina")).toBeFocused();
  await expectDrawn(page, 1);

  // Subito, senza aspettare che si salvi da solo
  await barButton(page, "Elimina").click();
  await question(page).getByRole("button", { name: "Sposta nel Cestino" }).click();
  await expect(sheetBar(page)).toHaveCount(0);
  await expect(notice(page)).toBeVisible();
  await expect(recents(page).getByText(/^Foglio senza titolo/)).toHaveCount(0);
  const saves = (await callsOf(page, "save_composition")).length;
  expect(saves).toBeGreaterThan(0);
  // Passati i 6 secondi è nel Cestino, e il salvataggio automatico non l'ha rifatto
  await expect.poll(async () => (await callsOf(page, "trash_document")).length, { timeout: 12_000 }).toBe(1);
  expect(await callsOf(page, "save_composition")).toHaveLength(saves);
  await expect(recents(page).getByText(/^Foglio senza titolo/)).toHaveCount(0);
});

test("elimina: dal foglio, Annulla lo riporta com'era", async ({ page }) => {
  await openWithPhoto(page);
  await barButton(page, "Elimina").click();
  await question(page).getByRole("button", { name: "Sposta nel Cestino" }).click();
  await notice(page).getByRole("button", { name: "Annulla" }).click();
  await expect(notice(page)).toHaveCount(0);
  await recents(page).getByRole("button", { name: /^Apri Foglio senza titolo/ }).click();
  await expectDrawn(page, 1);
});

test("elimina: dai recenti, con i tre puntini", async ({ page }) => {
  await openApp(page, { scenario: "documenti-stampe" });
  const items = recents(page).getByRole("listitem");
  const first = items.first();
  const name = (await first.locator("[data-selectable]").textContent())!;
  const dots = recents(page).getByRole("button", { name: `Azioni per ${name}`, exact: true });
  await dots.click();
  await expect(page.getByRole("menuitem")).toHaveText(["Modifica e stampa", "Mostra nel Finder", "Elimina"]);
  await menuAction(page, "Mostra nel Finder").click();
  await expect.poll(async () => (await callsOf(page, "reveal_scan")).length).toBe(1);
  await dots.click();
  await menuAction(page, "Elimina").click();
  await question(page).getByRole("button", { name: "Annulla" }).click();
  await expect(dots).toBeFocused();
  await dots.click();
  await menuAction(page, "Elimina").click();
  await expect(question(page)).toContainText(name);
  await question(page).getByRole("button", { name: "Sposta nel Cestino" }).click();
  await expect(dots).toHaveCount(0);
  // Cambiando pagina l'avviso resta, e Annulla la riporta
  await page.getByRole("button", { name: /^Documenti/ }).first().click();
  await notice(page).getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("main").getByText(name).first()).toBeVisible();
  expect(await callsOf(page, "trash_document")).toHaveLength(0);
});

test("elimina: durante la stampa non si può, dal foglio, dai recenti e da Documenti", async ({ page }) => {
  await openWithPhoto(page);
  await expect(sheetBar(page)).toContainText("salvato");
  // La domanda aperta se ne va con la stampa, e a stampa finita non ricompare
  await barButton(page, "Elimina").click();
  await expect(question(page)).toBeVisible();
  await holdJobs(page, true);
  await composePanel(page).getByRole("button", { name: /^Stampa il foglio/ }).click();
  await expect(question(page)).toHaveCount(0);
  const why = "Non durante una stampa";
  await expect(barButton(page, "Elimina")).toBeDisabled();
  await expect(barButton(page, "Elimina")).toHaveAttribute("title", why);
  await barButton(page, "Chiudi").click();
  await recents(page).getByRole("button", { name: /^Azioni per Foglio senza titolo/ }).click();
  await expect(menuAction(page, "Elimina")).toBeDisabled();
  await expect(menuAction(page, "Elimina")).toHaveAttribute("title", why);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Documenti/ }).first().click();
  await docCard(page, "Foglio senza titolo").click();
  const doc = docPanel(page);
  await expect(doc.getByRole("button", { name: "Elimina", exact: true })).toBeDisabled();
  await holdJobs(page, false);
  await expect(doc.getByRole("button", { name: "Elimina", exact: true })).toBeEnabled({ timeout: 20_000 });
  await expect(question(page)).toHaveCount(0);
});

test("elimina: mentre si salva il foglio è fermo, poi va nel Cestino", async ({ page }) => {
  const letGo = await holdCommand(page, "save_composition");
  await openWithPhoto(page);
  await theSheet(page).getByRole("button", { name: /^Scegli mare\.png/ }).click();
  await barButton(page, "Elimina").click();
  await question(page).getByRole("button", { name: "Sposta nel Cestino" }).click();
  await expect(page.getByText(/sposto nel Cestino/)).toBeVisible();
  await expect(page.locator("main[inert]")).toHaveCount(1);
  // Nemmeno da tastiera: dal Cestino torna com'era
  for (const key of ["Meta+d", "ArrowRight", "Delete", "Backspace"]) await page.keyboard.press(key);
  await expectDrawn(page, 1);
  await letGo();
  await expect(notice(page)).toBeVisible();
  expect(await page.evaluate(() => Object.values(window.__e2e.compositions).map((c) => c.composition.sheets[0].elements.length))).toEqual([1]);
  expect(await callsOf(page, "print_page")).toEqual([]);
});
