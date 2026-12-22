// Documenti (T2, contro-proposta T19): Rinomina nel pannello della scansione
// scelta. Il campo "Nome" prende il posto del nome, con il nome senza
// estensione; il pulsante Rinomina o Invio chiamano rename_document, Esc o
// Annulla chiudono senza chiamarlo. Gli errori, del campo o del backend,
// stanno sotto il campo con ruolo alert; un nome già usato si vede mentre si
// scrive e non arriva al backend.
// Scenario "documenti" (src/e2e/scenarios/archive.ts) all'ora fissa SCAN_NOW.
import type { Page } from "@playwright/test";
import { ARCHIVE_24 } from "../src/e2e/scenarios";
import { backend, docCard, docCards, docPanel, expect, openSection, test } from "./fixtures";

const byName = (name: string) => ARCHIVE_24.find((e) => e.name === name)!;

const renameButton = (page: Page) => docPanel(page).getByRole("button", { name: "Rinomina", exact: true });
const nameField = (page: Page) => docPanel(page).getByRole("textbox", { name: "Nome", exact: true });
/** Con il campo aperto, il pulsante che rinomina (quello con l'icona accanto al nome non c'è più) */
const saveButton = (page: Page) => docPanel(page).getByRole("button", { name: "Rinomina", exact: true });
const cancelButton = (page: Page) => docPanel(page).getByRole("button", { name: "Annulla", exact: true });
const fieldAlert = (page: Page) => docPanel(page).getByRole("alert");

/** Gli argomenti delle chiamate a rename_document, nell'ordine */
const renameCalls = (page: Page) =>
  page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "rename_document").map((c) => c.args));

/** Sceglie la scansione e apre il campo del nome */
async function startRename(page: Page, name: string) {
  await docCard(page, name).click();
  await expect(docPanel(page).getByRole("heading", { name, exact: true })).toBeVisible();
  await openField(page, name);
}

/** Apre il campo sulla scansione già scelta: nome di adesso, senza errori */
async function openField(page: Page, name: string) {
  await renameButton(page).click();
  await expect(nameField(page)).toBeVisible();
  // Il nome senza estensione, pronto da cambiare
  await expect(nameField(page)).toHaveValue(name);
  await expect(fieldAlert(page)).toHaveCount(0);
}

/** Il messaggio d'errore sta sotto il campo */
async function expectAlertBelowField(page: Page) {
  const field = await nameField(page).boundingBox();
  const alert = await fieldAlert(page).boundingBox();
  expect(field).not.toBeNull();
  expect(alert).not.toBeNull();
  expect(alert!.y).toBeGreaterThanOrEqual(field!.y + field!.height - 1);
}

// T2/AC7
test("documenti-rinomina: Rinomina rinomina il JPEG di due pagine, Invio il PDF, e la scansione resta scelta", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(24);
  const ricetta = byName("Ricetta nonna");
  const panel = docPanel(page);

  // Con il pulsante Rinomina
  await startRename(page, "Ricetta nonna");
  await nameField(page).fill("Ricetta della nonna");
  await saveButton(page).click();

  await expect(nameField(page)).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: "Ricetta della nonna", exact: true })).toBeVisible();
  await expect(panel).toContainText("JPG, 2 immagini");
  await expect(docCard(page, "Ricetta della nonna")).toHaveAttribute("aria-pressed", "true");
  await expect(docCard(page, "Ricetta nonna")).toHaveCount(0);
  await expect(docCards(page)).toHaveCount(24);
  expect(await renameCalls(page)).toEqual([{ id: ricetta.id, name: "Ricetta della nonna" }]);
  // Il finto backend ha rinominato nome e file, come archive.rs
  const archive = await backend(page, "archive");
  const renamed = archive.find((e) => e.name === "Ricetta della nonna");
  expect(renamed?.files).toEqual(["Ricetta della nonna – 1.jpg", "Ricetta della nonna – 2.jpg"]);
  expect(renamed).toMatchObject({ format: ricetta.format, pages: ricetta.pages, createdAt: ricetta.createdAt, bytes: ricetta.bytes });
  expect(archive.some((e) => e.name === "Ricetta nonna")).toBe(false);

  // Con Invio
  const gas = byName("Bolletta gas");
  await startRename(page, "Bolletta gas");
  await nameField(page).fill("Bolletta gas novembre");
  await nameField(page).press("Enter");

  await expect(nameField(page)).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: "Bolletta gas novembre", exact: true })).toBeVisible();
  await expect(docCard(page, "Bolletta gas novembre")).toHaveAttribute("aria-pressed", "true");
  await expect(docCard(page, "Ricetta della nonna")).toHaveAttribute("aria-pressed", "false");
  await expect(docCard(page, "Bolletta gas")).toHaveCount(0);
  await expect(docCards(page)).toHaveCount(24);
  expect(await renameCalls(page)).toEqual([
    { id: ricetta.id, name: "Ricetta della nonna" },
    { id: gas.id, name: "Bolletta gas novembre" },
  ]);
  const pdf = (await backend(page, "archive")).find((e) => e.name === "Bolletta gas novembre");
  expect(pdf?.files).toEqual(["Bolletta gas novembre.pdf"]);
});

// T2/AC8
test("documenti-rinomina-errore: un nome già usato lascia il campo aperto con il messaggio sotto", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  const gas = byName("Bolletta gas");

  await startRename(page, "Bolletta gas");
  // "Bolletta luce" c'è già: solo le maiuscole sono diverse
  await nameField(page).fill("bolletta LUCE");

  // Si vede mentre si scrive: il campo in errore e Rinomina che non parte
  await expect(fieldAlert(page)).toContainText("C'è già un documento con questo nome");
  await expect(nameField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(saveButton(page)).toBeDisabled();
  await nameField(page).press("Enter");
  await expect(nameField(page)).toBeVisible();
  await expect(nameField(page)).toHaveValue("bolletta LUCE");
  await expectAlertBelowField(page);
  // Niente arriva al backend
  expect(await renameCalls(page)).toEqual([]);

  // Un nome libero toglie l'errore
  await nameField(page).fill("bolletta LUCE gennaio");
  await expect(fieldAlert(page)).toHaveCount(0);
  await expect(saveButton(page)).toBeEnabled();

  // Niente è cambiato
  await nameField(page).press("Escape");
  await expect(docPanel(page).getByRole("heading", { name: "Bolletta gas", exact: true })).toBeVisible();
  await expect(docCard(page, "Bolletta gas")).toHaveAttribute("aria-pressed", "true");
  await expect(docCards(page)).toHaveCount(24);
  const archive = await backend(page, "archive");
  expect(archive.find((e) => e.id === gas.id)).toEqual(gas);
  expect(archive.filter((e) => e.name.toLowerCase() === "bolletta luce")).toHaveLength(1);
});

// T2/AC9
test("documenti-rinomina-validazione: nome vuoto, con / o :, o oltre 150 byte → Nome non valido, senza chiamare il backend", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  const ricetta = byName("Ricetta nonna");
  await docCard(page, "Ricetta nonna").click();
  await expect(docPanel(page).getByRole("heading", { name: "Ricetta nonna", exact: true })).toBeVisible();

  const invalid = [
    "",
    "   ",
    "Ricetta/nonna",
    "Ricetta: nonna",
    "x".repeat(151),
    // 76 caratteri, 152 byte: conta la lunghezza in byte, non i caratteri
    "è".repeat(76),
  ];
  for (const name of invalid) {
    // Ogni nome da un campo appena aperto, senza l'errore del giro prima
    await openField(page, "Ricetta nonna");
    await nameField(page).fill(name);
    // Invio come Rinomina: vale anche se Rinomina è spento con un nome non valido
    await nameField(page).press("Enter");
    await expect(fieldAlert(page), JSON.stringify(name)).toContainText("Nome non valido");
    await expect(nameField(page)).toBeVisible();
    await expectAlertBelowField(page);
    await cancelButton(page).click();
    await expect(nameField(page)).toHaveCount(0);
  }

  // Anche con il clic su Rinomina, quando è cliccabile
  await openField(page, "Ricetta nonna");
  await nameField(page).fill("a/b");
  if (await saveButton(page).isEnabled()) await saveButton(page).click();
  await expect(fieldAlert(page)).toContainText("Nome non valido");
  await expectAlertBelowField(page);

  expect(await renameCalls(page)).toEqual([]);
  await expect(docCard(page, "Ricetta nonna")).toHaveAttribute("aria-pressed", "true");
  expect((await backend(page, "archive")).find((e) => e.id === ricetta.id)).toEqual(ricetta);
});

// T2/AC10
test("documenti-rinomina-annulla: Esc e Annulla chiudono il campo senza chiamare il backend", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  const gas = byName("Bolletta gas");
  const panel = docPanel(page);

  // Esc
  await startRename(page, "Bolletta gas");
  await nameField(page).fill("Un altro nome");
  await nameField(page).press("Escape");
  await expect(nameField(page)).toHaveCount(0);
  await expect(renameButton(page)).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Bolletta gas", exact: true })).toBeVisible();
  await expect(docCard(page, "Bolletta gas")).toHaveAttribute("aria-pressed", "true");

  // Annulla, con un nome valido già scritto
  await openField(page, "Bolletta gas");
  await nameField(page).fill("Bolletta gas dicembre");
  await cancelButton(page).click();
  await expect(nameField(page)).toHaveCount(0);
  await expect(renameButton(page)).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Bolletta gas", exact: true })).toBeVisible();

  // Riaperto, riparte dal nome di adesso
  await openField(page, "Bolletta gas");
  await nameField(page).press("Escape");
  await expect(nameField(page)).toHaveCount(0);

  expect(await renameCalls(page)).toEqual([]);
  await expect(docCard(page, "Bolletta gas")).toBeVisible();
  await expect(docCard(page, "Bolletta gas dicembre")).toHaveCount(0);
  expect((await backend(page, "archive")).find((e) => e.id === gas.id)).toEqual(gas);
});
