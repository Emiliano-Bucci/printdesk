// La barra laterale della contro-proposta (T6): le tre voci e in fondo
// il tema (T42), larga 220 px, senza il blocco di stato (lo stato è nella pillola); l'editor a
// finestra intera, con Chiudi, il nome del file e il dettaglio nella barra del
// titolo; la barra stretta a icone (`/?barra-stretta`) che non c'è più.
// Tavole cp/scrivania-stato.html e cp/editor.html; catalogo sistema.md
// («Cosa sparisce») ed editor.md («Cornice»).
import type { Locator, Page } from "@playwright/test";
import {
  chooseFiles,
  desk,
  editorClose,
  editorTitle,
  expect,
  goTo,
  makePdf,
  navItem,
  openApp,
  pill,
  pillWord,
  printTile,
  sections,
  sidebar,
  test,
  titleBar,
  type Place,
} from "./fixtures";

const PLACES: Place[] = ["Scrivania", "Documenti", "Stampanti"];
/** La larghezza della barra laterale nelle tavole (`.side`) */
const SIDEBAR_WIDTH = 220;
/** L'altezza della barra del titolo nelle tavole (`.bar`) */
const TITLE_BAR_HEIGHT = 52;
/** Il blocco di stato di prima, in fondo alla barra laterale */
const statusBlock = (page: Page) => page.getByRole("region", { name: "Stato della stampante" });
/** La barra laterale: la `complementary` che contiene le voci */
const bar = (page: Page) => sidebar(page).filter({ has: sections(page) });
/** Il testo visibile di un elemento, con gli spazi ridotti a uno */
const textOf = async (el: Locator) => (await el.evaluate((node: HTMLElement) => node.innerText)).replace(/\s+/g, " ").trim();
const box = async (el: { boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null> }) => {
  const b = await el.boundingBox();
  expect(b).not.toBeNull();
  return b!;
};

test("barra laterale: solo le voci", async ({ page }) => {
  // Con dei documenti: accanto a Documenti c'è il conteggio
  await openApp(page, { scenario: "archivio" });
  await expect(pillWord(page)).toHaveText("Pronta");

  const side = bar(page);
  await expect(side).toHaveCount(1);
  expect(Math.round((await box(side)).width), "la barra laterale è larga 220 px").toBe(SIDEBAR_WIDTH);

  // Le tre voci, in quest'ordine, e Documenti con il conteggio
  const items = sections(page).getByRole("button");
  await expect(items).toHaveCount(3);
  for (const [i, place] of PLACES.entries()) {
    await expect(navItem(page, place)).toBeVisible();
    await expect(items.nth(i)).toHaveAccessibleName(new RegExp(`^${place}\\b`));
  }
  const documents = navItem(page, "Documenti");
  const count = (await documents.getAttribute("aria-label"))?.match(/^Documenti, (\d+)$/)?.[1];
  expect(count, "Documenti ha il conteggio nel nome").toMatch(/^\d+$/);
  await expect(documents).toContainText(count!);
  await expect(navItem(page, "Scrivania")).toHaveAttribute("aria-current", "page");

  // Nessun blocco di stato, né qui né altrove: lo stato è nella pillola
  await expect(statusBlock(page)).toHaveCount(0);
  await expect(pill(page)).toBeVisible();

  // Sotto le voci solo il tema (T42): nessun altro testo, controllo o immagine
  const theme = side.getByRole("group", { name: "Tema" });
  expect(await textOf(side)).toBe(`${await textOf(sections(page))} ${await textOf(theme)}`);
  await expect(side.getByRole("button")).toHaveCount(6);
  await expect(theme.getByRole("button")).toHaveCount(3);
  await expect(side.getByRole("link")).toHaveCount(0);
  await expect(side.getByRole("img")).toHaveCount(0);
  await expect(side.getByRole("heading")).toHaveCount(0);

  // Così in ogni pagina della barra
  for (const place of ["Documenti", "Stampanti"] as const) {
    await goTo(page, place);
    expect(Math.round((await box(side)).width)).toBe(SIDEBAR_WIDTH);
    await expect(statusBlock(page)).toHaveCount(0);
    expect(await textOf(side)).toBe(`${await textOf(sections(page))} ${await textOf(theme)}`);
    await expect(side.getByRole("button")).toHaveCount(6);
  }
});

const PDF3 = { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) };
/** Un nome lungo: si accorcia prima della pillola, che resta al centro */
const LONG_NAME = "relazione-trimestrale-del-condominio-di-via-garibaldi-con-tutti-gli-allegati-2026.pdf";

/** Chiudi, nome e dettaglio a sinistra nella barra del titolo, la pillola al centro della finestra */
async function expectFullWindowEditor(page: Page, name: string, detail: string) {
  const width = page.viewportSize()!.width;
  const titlebar = titleBar(page);
  await expect(titlebar).toHaveCount(1);
  await expect(titlebar).toBeVisible();
  const barBox = await box(titlebar);
  expect(
    { x: Math.round(barBox.x), y: Math.round(barBox.y), width: Math.round(barBox.width), height: Math.round(barBox.height) },
    "la barra del titolo prende tutta la larghezza della finestra, alta 52 px",
  ).toEqual({ x: 0, y: 0, width, height: TITLE_BAR_HEIGHT });

  // Senza barra laterale
  await expect(sections(page)).toBeHidden();

  const close = titlebar.getByRole("button", { name: "Chiudi", exact: true });
  const title = editorTitle(page, name);
  const sub = titlebar.getByText(detail, { exact: true });
  await expect(close).toBeVisible();
  await expect(title).toBeVisible();
  await expect(sub).toBeVisible();
  // Il Chiudi dell'editor è quello della barra del titolo: uno solo
  await expect(editorClose(page)).toHaveCount(1);
  // L'intestazione dell'editor non li ripete più
  await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(1);
  await expect(page.getByText(detail, { exact: true })).toHaveCount(1);

  const p = await box(pill(page));
  const c = await box(close);
  const t = await box(title);
  const s = await box(sub);
  // La pillola al centro della finestra, dentro la barra del titolo
  expect(Math.abs(p.x + p.width / 2 - width / 2), "la pillola è al centro della finestra").toBeLessThanOrEqual(1);
  expect(p.y).toBeGreaterThanOrEqual(0);
  expect(p.y + p.height).toBeLessThanOrEqual(TITLE_BAR_HEIGHT);
  // Da sinistra: Chiudi, poi nome e dettaglio, tutti prima della pillola e dentro la barra
  expect(c.x, "Chiudi sta nella metà sinistra").toBeLessThan(width / 2);
  expect(c.x + c.width, "il nome viene dopo Chiudi").toBeLessThanOrEqual(t.x);
  expect(c.x + c.width, "il dettaglio viene dopo Chiudi").toBeLessThanOrEqual(s.x);
  for (const [what, b] of [
    ["Chiudi", c],
    ["il nome", t],
    ["il dettaglio", s],
  ] as const) {
    expect(b.x + b.width, `${what} sta a sinistra della pillola`).toBeLessThanOrEqual(p.x);
    expect(b.y, `${what} sta nella barra del titolo`).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height, `${what} sta nella barra del titolo`).toBeLessThanOrEqual(TITLE_BAR_HEIGHT);
  }
}

test("editor: finestra intera", async ({ page }) => {
  await openApp(page);
  await expect(pillWord(page)).toHaveText("Pronta");
  const chooser = page.waitForEvent("filechooser");
  await printTile(page).click();
  await (await chooser).setFiles(PDF3);
  await expectFullWindowEditor(page, "relazione.pdf", "3 pagine, A4, dal Mac");

  // Con un nome lungo la pillola resta al centro e il nome si accorcia prima di lei
  await chooseFiles(page, { ...PDF3, name: LONG_NAME });
  await expectFullWindowEditor(page, LONG_NAME, "3 pagine, A4, dal Mac");

  // Chiudi riporta alla Scrivania, con la barra laterale
  await editorClose(page).click();
  await expect(desk(page)).toBeVisible();
  await expect(sections(page)).toBeVisible();
  expect(Math.round((await box(bar(page))).width)).toBe(SIDEBAR_WIDTH);
});

test("barra stretta: non c'è più", async ({ page }) => {
  // La Scrivania normale, per confronto
  await openApp(page, { scenario: "carta-finita" });
  await expect(pillWord(page)).toHaveText("Serve carta");
  await expect(navItem(page, "Scrivania")).toHaveAttribute("aria-current", "page");
  const main = page.getByRole("main");
  const normal = { side: await box(bar(page)), main: await box(main), pill: await box(pill(page)) };

  await page.goto("/?barra-stretta");
  await expect(pillWord(page)).toHaveText("Serve carta");
  // La Scrivania, come senza il parametro: la barra laterale intera, le voci con il loro nome
  const side = bar(page);
  expect(Math.round((await box(side)).width), "la barra laterale è intera, larga 220 px").toBe(SIDEBAR_WIDTH);
  await expect(desk(page)).toBeVisible();
  for (const place of PLACES) {
    await expect(navItem(page, place)).toBeVisible();
    await expect(navItem(page, place)).toContainText(place);
  }
  await expect(navItem(page, "Scrivania")).toHaveAttribute("aria-current", "page");
  expect(await box(side)).toEqual(normal.side);
  expect(await box(main)).toEqual(normal.main);
  expect(await box(pill(page))).toEqual(normal.pill);
  // Niente stato in breve nella barra: né il blocco né le sue icone
  await expect(statusBlock(page)).toHaveCount(0);
  await expect(side.getByRole("img")).toHaveCount(0);

  // Le voci funzionano come sempre
  await goTo(page, "Documenti");
  await expect(navItem(page, "Documenti")).toHaveAttribute("aria-current", "page");
  expect(Math.round((await box(side)).width)).toBe(SIDEBAR_WIDTH);
});

test("barra: schermo intero", async ({ page }) => {
  await openApp(page);
  const first = navItem(page, "Scrivania");
  /** Entra o esce: durante l'animazione la pagina si ridimensiona e la finestra dice ancora com'era, poi manda il suo evento */
  const fullscreen = (on: boolean) =>
    page.evaluate(async (on) => {
      window.dispatchEvent(new Event("resize"));
      await new Promise((r) => setTimeout(r, 400));
      window.__e2e.fullscreen = on;
      const tauri = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      await tauri.invoke("plugin:event|emit", { event: "tauri://resize", payload: { width: 1512, height: 982 } });
    }, on);
  expect((await box(first)).y).toBe(58);
  await fullscreen(true);
  await expect.poll(async () => (await box(first)).y).toBe(12);
  await chooseFiles(page, { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(2) });
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  expect((await box(editorClose(page))).x).toBe(16);
  await fullscreen(false);
  await expect.poll(async () => (await box(editorClose(page))).x).toBe(82);
  await editorClose(page).click();
  await expect.poll(async () => (await box(first)).y).toBe(58);
});
