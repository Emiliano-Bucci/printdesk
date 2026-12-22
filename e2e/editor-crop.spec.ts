// Il ritaglio nell'editor (lotto 3, T3; design/proposte-ux/b3-editor-ritaglio.html):
// Ritaglia apre il ritaglio su sfondo scuro con i bordi del foglio già cercati,
// Applica (o Invio) sostituisce la pagina con quella ritagliata, Esc annulla.
//
// Le immagini di prova stanno in e2e/crop (le rifà e2e/crop/make-images.mjs),
// entrambe JPEG a 300 dpi:
// - foglio-storto.jpg: 230 × 315 mm, un foglio chiaro di 208 × 295 mm ruotato
//   di 2,2° su sfondo scuro (findEdges lo trova: 208 × 295 mm, -2,2°);
// - bianco-su-bianco.jpg: 200 × 260 mm, un foglio bianco su bianco (i bordi
//   non si trovano).
//
// Cosa si aspetta dall'interfaccia, per ruolo e testo accessibile:
// - il pannello del ritaglio è un landmark complementary (un <aside>, come il
//   pannello di stampa) con il titolo "Ritaglia e raddrizza";
// - dentro: "Rileva bordi del foglio", le proporzioni Libero / A4 / 10×15 / 1:1,
//   "90° a sinistra" e "90° a destra", il valore di Raddrizza scritto come
//   "+2,2°" (una cifra decimale, la virgola), i pulsanti "Raddrizza di 0,1° in
//   meno" / "Raddrizza di 0,1° in più", i campi delle misure in mm etichettati
//   con "larg." (o larghezza) e "alt." (o altezza), Ripristina e Applica;
// - i quattro angoli del rettangolo si trascinano e hanno un nome accessibile
//   che comincia con "Angolo in alto a sinistra", "Angolo in alto a destra",
//   "Angolo in basso a sinistra", "Angolo in basso a destra".
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import type { Locator, Page } from "@playwright/test";
import { A4_300DPI, editorTitle, expect, openPrint, printButton, sentPages, test } from "./fixtures";

const image = (file: string, name: string) => ({
  name,
  mimeType: "image/jpeg",
  buffer: readFileSync(new URL(`./crop/${file}`, import.meta.url)),
});
const crooked = () => image("foglio-storto.jpg", "foglio.jpg");
const whiteOnWhite = () => image("bianco-su-bianco.jpg", "bianco.jpg");

/** I pixel per millimetro delle immagini di prova (300 dpi) */
const PX_PER_MM = 300 / 25.4;
/** Il foglio dentro foglio-storto.jpg, in millimetri */
const SHEET_MM = { width: 208, height: 295 };
/** La pagina intera di bianco-su-bianco.jpg, in millimetri */
const WHITE_PAGE_MM = { width: 200, height: 260 };

const FOUND = /^Bordi del foglio trovati e raddrizzati di (\d+,\d)°: controlla e applica$/;
const NOT_FOUND = "Bordi non trovati: sistema gli angoli a mano";

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" });
const cropButton = (page: Page) => toolbar(page).getByRole("button", { name: "Ritaglia" });
const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });
/** Il pannello a destra del ritaglio */
const cropPanel = (page: Page) => page.getByRole("complementary").filter({ has: cropHeading(page) });
const widthField = (page: Page) => cropPanel(page).getByLabel(/larg/i);
const heightField = (page: Page) => cropPanel(page).getByLabel(/alt/i);
/** Il valore di Raddrizza: "+2,2°", "0,0°", "−1,5°" */
const straightenValue = (page: Page) => cropPanel(page).getByText(/^[+−-]?\d+,\d°$/);
const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });

/** Un numero scritto all'italiana ("+2,2°", "−0,1") */
const number = (text: string) => Number(text.replace("°", "").replace("−", "-").replace(",", "."));

/** Il numero di un campo delle misure: il valore se è un campo, altrimenti il testo */
async function mm(field: Locator): Promise<number> {
  const raw = await field.evaluate((el) => ("value" in el && typeof el.value === "string" ? el.value : (el.textContent ?? "")));
  const n = Number.parseInt(raw.replace(/[^\d]/g, ""), 10);
  expect(Number.isFinite(n), `misura non leggibile: "${raw}"`).toBe(true);
  return n;
}

async function measures(page: Page) {
  return { width: await mm(widthField(page)), height: await mm(heightField(page)) };
}

async function straighten(page: Page): Promise<number> {
  return number((await straightenValue(page).textContent()) ?? "");
}

/** Apre il ritaglio e aspetta la ricerca dei bordi: la riga che dice com'è andata */
async function openCrop(page: Page, found: boolean) {
  await expect(cropButton(page)).toBeEnabled();
  await cropButton(page).click();
  await expect(cropHeading(page)).toBeVisible();
  if (found) await expect(page.getByText(FOUND)).toBeVisible({ timeout: 10_000 });
  else await expect(page.getByText(NOT_FOUND, { exact: true })).toBeVisible({ timeout: 10_000 });
}

/** Il colore di un pixel dello schermo: uno screenshot di 1 × 1 */
async function pixelAt(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const png = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 }, animations: "disabled" });
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    if (type === "IDAT") idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  // Una riga di un pixel: con qualunque filtro i byte sono quelli del colore (non ci sono vicini)
  const raw = inflateSync(Buffer.concat(idat));
  return [raw[1], raw[2], raw[3]];
}
const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test("ritaglio-bordi-trovati: Ritaglia apre il ritaglio scuro sul foglio trovato e già raddrizzato", async ({ page }) => {
  await openPrint(page, { file: crooked() });
  await openCrop(page, true);

  // La riga dice di quanto si è raddrizzato: 2,2° con una cifra decimale
  const said = (await page.getByText(FOUND).textContent())!.match(FOUND)![1];
  const angle = number(said);
  expect(angle).toBeGreaterThanOrEqual(1.9);
  expect(angle).toBeLessThanOrEqual(2.5);
  // Il raddrizzamento è già applicato: Raddrizza vale quanto dice la riga
  await expect(straightenValue(page)).toBeVisible();
  expect(Math.abs(await straighten(page))).toBeCloseTo(angle, 5);

  // Il rettangolo sta sugli angoli trovati: misura il foglio, 208 × 295 mm
  const size = await measures(page);
  expect(Math.abs(size.width - SHEET_MM.width), `larghezza ${size.width} mm`).toBeLessThanOrEqual(3);
  expect(Math.abs(size.height - SHEET_MM.height), `altezza ${size.height} mm`).toBeLessThanOrEqual(3);

  // Lo sfondo del ritaglio è scuro: a sinistra del pannello, fuori dal foglio
  const panel = await cropPanel(page).boundingBox();
  expect(panel).not.toBeNull();
  for (const y of [panel!.y + 150, panel!.y + panel!.height - 150]) {
    const color = await pixelAt(page, panel!.x - 10, y);
    expect(luminance(color), `colore dello sfondo a ${Math.round(y)} px: rgb(${color.join(", ")})`).toBeLessThan(80);
  }
});

test("ritaglio-bordi-non-trovati: su bianco il rettangolo prende la pagina intera e lo dice", async ({ page }) => {
  await openPrint(page, { file: whiteOnWhite() });
  await openCrop(page, false);
  await expect(page.getByText(FOUND)).toHaveCount(0);
  expect(await measures(page)).toEqual(WHITE_PAGE_MM);
  expect(await straighten(page)).toBe(0);
});

test("ritaglio-applica-e-stampa: Applica e Invio sostituiscono le pagine, print_page riceve i JPEG ritagliati", async ({ page }) => {
  await openPrint(page, { file: crooked() });
  await page.locator('input[type="file"][aria-label="Aggiungi un file"]').setInputFiles(image("foglio-storto.jpg", "retro.jpg"));
  await expect(editorTitle(page, "foglio.jpg e un altro")).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 2 pagine");

  // Pagina 1: con il pulsante Applica
  await openCrop(page, true);
  const first = await measures(page);
  await cropPanel(page).getByRole("button", { name: "Applica" }).click();
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();

  // Pagina 2: con Invio
  await page.getByRole("region", { name: "Pagine" }).getByRole("button", { name: "Mostra la pagina 2" }).click();
  await expect(page.getByText("Foglio 2 di 2", { exact: true })).toBeVisible();
  await openCrop(page, true);
  const second = await measures(page);
  await page.keyboard.press("Enter");
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();

  await printButton(page).click();
  await finished(page);
  const sent = await sentPages(page);
  expect(sent).toHaveLength(2);
  // Ogni JPEG è grande quanto il rettangolo applicato (le misure in mm, arrotondate al millimetro)
  for (const [k, size] of [first, second].entries()) {
    const expected = { width: size.width * PX_PER_MM, height: size.height * PX_PER_MM };
    const got = { width: sent[k].width, height: sent[k].height };
    const note = `pagina ${k + 1}: ${got.width} × ${got.height} px, rettangolo di ${size.width} × ${size.height} mm`;
    expect(Math.abs(got.width - expected.width), note).toBeLessThanOrEqual(6);
    expect(Math.abs(got.height - expected.height), note).toBeLessThanOrEqual(6);
  }
});

test("ritaglio-esc-annulla: Esc chiude il ritaglio e la pagina resta com'era", async ({ page }) => {
  await openPrint(page, { file: crooked() });
  await openCrop(page, true);
  // Una modifica nel ritaglio, che Esc butta via
  const before = await measures(page);
  await cropPanel(page).getByRole("button", { name: "1:1", exact: true }).click();
  await expect.poll(() => measures(page)).not.toEqual(before);

  await page.keyboard.press("Escape");
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();
  await expect(page.getByRole("main").getByRole("img", { name: "La pagina 1 sul foglio A4" })).toBeVisible();

  // La pagina non è ritagliata: alla stampa è il foglio A4 intero, come senza ritaglio
  await printButton(page).click();
  await finished(page);
  const sent = await sentPages(page);
  expect(sent.map((p) => [p.width, p.height])).toEqual([[A4_300DPI.width, A4_300DPI.height]]);
});

test("ritaglio-proporzioni-rotazione-raddrizza: A4, 90° a destra e + di Raddrizza", async ({ page }) => {
  await openPrint(page, { file: crooked() });
  await openCrop(page, true);
  const panel = cropPanel(page);

  // A4: il rettangolo in proporzione 210:297, in verticale come il foglio
  await panel.getByRole("button", { name: "A4", exact: true }).click();
  await expect.poll(async () => {
    const s = await measures(page);
    return Math.abs(s.height / s.width - 297 / 210);
  }).toBeLessThanOrEqual(0.01);
  const portrait = await measures(page);
  expect(portrait.height).toBeGreaterThan(portrait.width);

  // 90° a destra: larghezza e altezza si scambiano, sempre A4
  await panel.getByRole("button", { name: "90° a destra" }).click();
  await expect.poll(() => measures(page)).not.toEqual(portrait);
  const landscape = await measures(page);
  expect(Math.abs(landscape.width - portrait.height), `${JSON.stringify(landscape)} dopo ${JSON.stringify(portrait)}`).toBeLessThanOrEqual(1);
  expect(Math.abs(landscape.height - portrait.width), `${JSON.stringify(landscape)} dopo ${JSON.stringify(portrait)}`).toBeLessThanOrEqual(1);
  expect(Math.abs(landscape.width / landscape.height - 297 / 210)).toBeLessThanOrEqual(0.01);

  // + di Raddrizza: un decimo di grado in più, e il rettangolo resta A4
  const angle = await straighten(page);
  await panel.getByRole("button", { name: /0,1° in più/ }).click();
  await expect.poll(() => straighten(page)).toBeCloseTo(angle + 0.1, 5);
  const after = await measures(page);
  expect(Math.abs(after.width / after.height - 297 / 210), JSON.stringify(after)).toBeLessThanOrEqual(0.01);
});

test("ritaglio-rileva-bordi-di-nuovo: dopo aver spostato un angolo, Rileva bordi rimette il rettangolo sul foglio", async ({ page }) => {
  await openPrint(page, { file: crooked() });
  await openCrop(page, true);
  const found = await measures(page);

  // L'angolo in alto a sinistra trascinato verso il centro
  const corner = page.getByLabel(/^Angolo in alto a sinistra/);
  await expect(corner).toBeVisible();
  const box = (await corner.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 80, { steps: 8 });
  await page.mouse.move(from.x + 120, from.y + 160, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => measures(page)).not.toEqual(found);
  const moved = await measures(page);
  expect(moved.width).toBeLessThan(found.width);
  expect(moved.height).toBeLessThan(found.height);

  await cropPanel(page).getByRole("button", { name: /^Rileva bordi del foglio/ }).click();
  await expect.poll(() => measures(page)).toEqual(found);
  await expect(page.getByText(FOUND)).toBeVisible();
});
