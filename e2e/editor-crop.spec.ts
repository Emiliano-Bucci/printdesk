// Il ritaglio nell'editor (T15 della contro-proposta, tavola cp/ritaglio.html):
// Ritaglia apre il ritaglio sul palco scuro con i bordi del foglio già cercati,
// Applica (o Invio) sostituisce la pagina con quella ritagliata, Annulla (in
// alto o in basso) ed Esc la lasciano com'era.
//
// Le immagini di prova stanno in e2e/crop (le rifà e2e/crop/make-images.mjs),
// entrambe JPEG a 300 dpi:
// - foglio-storto.jpg: 230 × 315 mm, un foglio chiaro di 208 × 295 mm ruotato
//   di 2,2° su sfondo scuro (findEdges lo trova: 208 × 295 mm, -2,2°);
// - bianco-su-bianco.jpg: 200 × 260 mm, un foglio bianco su bianco (i bordi
//   non si trovano).
//
// Cosa si aspetta dall'interfaccia, per ruolo e testo accessibile, sta in
// e2e/aiuti/ritaglio.ts; in più:
// - nel pannello le proporzioni Libero / A4 / 10×15 / 1:1, "90° a sinistra" e
//   "90° a destra", il cursore Raddrizza con il valore scritto come "+2,2°"
//   (una cifra decimale, la virgola), "Torna ai bordi trovati", Annulla e Applica;
// - le misure in fondo alla pagina ("208 × 295 mm, quasi A4") aprono il
//   riquadro "Misure del ritaglio" con i campi e "Riparti dalla pagina intera";
// - i quattro angoli del rettangolo si trascinano e hanno un nome accessibile
//   che comincia con "Angolo in alto a sinistra", "Angolo in alto a destra",
//   "Angolo in basso a sinistra", "Angolo in basso a destra".
import { inflateSync } from "node:zlib";
import type { Locator, Page } from "@playwright/test";
import {
  crookedSheet,
  cropButton,
  cropHeading,
  cropPanel,
  cropSize,
  cropSizeTag,
  installCropStops,
  openCrop as open,
  releaseCrop,
  stopCropAt,
  waitCropStopped,
  whiteOnWhite,
} from "./aiuti/ritaglio";
import { editorClose } from "./aiuti/editor";
import { cancelRun, printTestSheet, runPanel } from "./aiuti/stampa";
import { leggibilita } from "./contrasto";
import { A4_300DPI, editorTitle, expect, holdJobs, openPrint, printButton, sentPages, test, titleBar } from "./fixtures";

/** I pixel per millimetro delle immagini di prova (300 dpi) */
const PX_PER_MM = 300 / 25.4;
/** Il foglio dentro foglio-storto.jpg, in millimetri */
const SHEET_MM = { width: 208, height: 295 };
/** La pagina intera di bianco-su-bianco.jpg, in millimetri */
const WHITE_PAGE_MM = { width: 200, height: 260 };

const FOUND = /^Bordi trovati e raddrizzati di (\d+,\d)°$/;
const NOT_FOUND = "Bordi non trovati: sistema gli angoli a mano";
/** Trovati, ma il rettangolo non è (o non è più) raddrizzato su di loro */
const AVAILABLE = "Bordi trovati: puoi tornarci dal pannello";

/** Il valore di Raddrizza: "+2,2°", "0,0°", "−1,5°" */
const straightenValue = (page: Page) => cropPanel(page).getByText(/^[+−-]?\d+,\d°$/);
const slider = (page: Page) => cropPanel(page).getByRole("slider", { name: "Raddrizza" });
const ratio = (page: Page, name: string) => cropPanel(page).getByRole("button", { name, exact: true });
const corner = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^Angolo ${name}`) });
const backToEdges = (page: Page) => cropPanel(page).getByRole("button", { name: "Torna ai bordi trovati" });
const sizeDialog = (page: Page) => page.getByRole("dialog", { name: "Misure del ritaglio" });
const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });

/** Un numero scritto all'italiana ("+2,2°", "−0,1") */
const number = (text: string) => Number(text.replace("°", "").replace("−", "-").replace(",", "."));

const measures = cropSize;

async function straighten(page: Page): Promise<number> {
  return number((await straightenValue(page).textContent()) ?? "");
}

/** Apre il ritaglio e controlla com'è andata la ricerca dei bordi */
async function openCrop(page: Page, found: boolean) {
  await open(page);
  await expect(found ? page.getByText(FOUND) : page.getByText(NOT_FOUND, { exact: true })).toBeVisible();
}

/** Trascina il centro di un elemento di (dx, dy) */
async function drag(page: Page, el: Locator, dx: number, dy: number) {
  const box = (await el.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 8 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
  await page.mouse.up();
}

/** Il ritaglio è chiuso, l'editor è ancora aperto e la pagina è il foglio A4 intero, non ritagliata */
async function expectUntouched(page: Page) {
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(editorTitle(page, "foglio.jpg")).toBeVisible();
  await expect(cropButton(page)).toBeVisible();
  await expect(page.getByRole("main").getByRole("img", { name: "La pagina 1 sul foglio A4" })).toBeVisible();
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
  await openPrint(page, { file: crookedSheet() });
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
  await openPrint(page, { file: crookedSheet() });
  await page.locator('input[type="file"][aria-label="Aggiungi un file"]').setInputFiles(crookedSheet("retro.jpg"));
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

test("ritaglio-chiudi: Chiudi chiede con un ritaglio non salvato, anche dopo una stampa annullata, non più dopo averlo stampato", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await openCrop(page, true);
  await cropPanel(page).getByRole("button", { name: "Applica" }).click();
  await expect(cropButton(page)).toBeVisible();
  const question = page.getByRole("alertdialog", { name: "Chiudere senza salvare?" });
  await editorClose(page).click();
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(question).toHaveCount(0);
  await expect(editorTitle(page, "foglio.jpg")).toBeVisible();

  // Annullata prima che esca un foglio, il ritaglio è ancora da salvare
  await holdJobs(page, true);
  await printButton(page).click();
  await cancelRun(page).click();
  await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible({ timeout: 10_000 });
  await holdJobs(page, false);
  for (const close of [editorClose(page), runPanel(page).getByRole("button", { name: "Fatto", exact: true })]) {
    await close.click();
    await question.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(question).toHaveCount(0);
    await expect(close).toBeFocused();
  }
  await runPanel(page).getByRole("button", { name: "Torna alle opzioni", exact: true }).click();
  await editorClose(page).click();
  await question.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(question).toHaveCount(0);

  await printButton(page).click();
  await finished(page);
  await editorClose(page).click();
  await expect(editorTitle(page, "foglio.jpg")).toHaveCount(0);
  await expect(question).toHaveCount(0);
});

/** Chiudi chiede: Annulla, e il documento resta */
async function expectCloseAsks(page: Page) {
  const question = page.getByRole("alertdialog", { name: "Chiudere senza salvare?" });
  await editorClose(page).click();
  await question.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(question).toHaveCount(0);
}
async function cropShownPage(page: Page) {
  await openCrop(page, true);
  await cropPanel(page).getByRole("button", { name: "Applica" }).click();
  await expect(cropButton(page)).toBeVisible();
}

test("ritaglio-chiudi: dopo una stampa rifiutata e lasciata Chiudi chiede ancora", async ({ page }) => {
  await openPrint(page, { scenario: "stampa-rifiutata", file: crookedSheet() });
  await cropShownPage(page);
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 10_000 });
  await runPanel(page).getByRole("button", { name: "Torna alle opzioni", exact: true }).click();
  await expectCloseAsks(page);
});

test("ritaglio-chiudi: il foglio di prova dopo una stampa annullata non conta come stampa del ritaglio", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await page.locator('input[type="file"][aria-label="Aggiungi un file"]').setInputFiles(crookedSheet("retro.jpg"));
  await expect(printButton(page)).toHaveText("Stampa 2 pagine");
  await cropShownPage(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await cancelRun(page).click();
  await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible({ timeout: 10_000 });
  await holdJobs(page, false);
  await runPanel(page).getByRole("button", { name: "Torna alle opzioni", exact: true }).click();
  await printTestSheet(page);
  await page.getByRole("main").getByRole("button", { name: "Non ora", exact: true }).click();
  await expect(printButton(page)).toBeEnabled();
  await expectCloseAsks(page);
});

test("ritaglio-chiudi: una pagina ritagliata ma esclusa dalla stampa resta da salvare", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await page.locator('input[type="file"][aria-label="Aggiungi un file"]').setInputFiles(crookedSheet("retro.jpg"));
  await expect(printButton(page)).toHaveText("Stampa 2 pagine");
  await cropShownPage(page);
  await page.getByRole("region", { name: "Pagine" }).getByRole("checkbox", { name: "Stampa la pagina 1", exact: true }).uncheck();
  await printButton(page).click();
  await finished(page);
  await expectCloseAsks(page);
});

test("ritaglio-esc-annulla: Esc chiude il ritaglio e la pagina resta com'era", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await openCrop(page, true);
  // Una modifica nel ritaglio, che Esc butta via
  const before = await measures(page);
  await cropPanel(page).getByRole("button", { name: "1:1", exact: true }).click();
  await expect.poll(() => measures(page)).not.toEqual(before);

  await page.keyboard.press("Escape");
  await expectUntouched(page);

  // La pagina non è ritagliata: alla stampa è il foglio A4 intero, come senza ritaglio
  await printButton(page).click();
  await finished(page);
  const sent = await sentPages(page);
  expect(sent.map((p) => [p.width, p.height])).toEqual([[A4_300DPI.width, A4_300DPI.height]]);
});

test("ritaglio-proporzioni-rotazione-raddrizza: A4, 90° a destra e le frecce di Raddrizza", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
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

  // La freccia sul cursore di Raddrizza: un decimo di grado in più, e il rettangolo resta A4
  const angle = await straighten(page);
  await slider(page).press("ArrowRight");
  await expect.poll(() => straighten(page)).toBeCloseTo(angle + 0.1, 5);
  const after = await measures(page);
  expect(Math.abs(after.width / after.height - 297 / 210), JSON.stringify(after)).toBeLessThanOrEqual(0.01);
});

test("ritaglio-torna-ai-bordi: dopo aver spostato un angolo, Torna ai bordi trovati rimette il rettangolo sul foglio", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await openCrop(page, true);
  const found = await measures(page);

  // L'angolo in alto a sinistra trascinato verso il centro
  await drag(page, corner(page, "in alto a sinistra"), 120, 160);
  const moved = await measures(page);
  expect(moved.width).toBeLessThan(found.width);
  expect(moved.height).toBeLessThan(found.height);

  await backToEdges(page).click();
  await expect.poll(() => measures(page)).toEqual(found);
  await expect(page.getByText(FOUND)).toBeVisible();
  await expect(ratio(page, "A4")).toHaveAttribute("aria-pressed", "true");
});

test("ritaglio-misure: le misure si scrivono in millimetri, e da lì si riparte dalla pagina intera", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await openCrop(page, true);
  const found = await measures(page);
  await ratio(page, "Libero").click();

  await cropSizeTag(page).click();
  const dialog = sizeDialog(page);
  await expect(dialog.getByRole("textbox", { name: "Larghezza" })).toBeFocused();
  await dialog.getByRole("textbox", { name: "Larghezza" }).fill("100");
  await page.keyboard.press("Enter");
  await dialog.getByRole("textbox", { name: "Altezza" }).fill("150");
  await page.keyboard.press("Enter");
  await expect.poll(() => measures(page)).toEqual({ width: 100, height: 150 });

  // Esc chiude il riquadro, non il ritaglio, e il fuoco torna sulle misure
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(cropHeading(page)).toBeVisible();
  await expect(cropSizeTag(page)).toBeFocused();

  // La pagina intera, dritta; i bordi trovati si riprendono
  await cropSizeTag(page).click();
  await dialog.getByRole("button", { name: "Riparti dalla pagina intera" }).click();
  await expect.poll(() => measures(page)).toEqual({ width: 230, height: 315 });
  expect(await straighten(page)).toBe(0);
  await backToEdges(page).click();
  await expect.poll(() => measures(page)).toEqual(found);
});

test("ritaglio-misure-non-confermate: una misura scritta senza Invio vale quando si lascia il riquadro", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await openCrop(page, true);
  await ratio(page, "Libero").click();
  const width = sizeDialog(page).getByRole("textbox", { name: "Larghezza" });
  const write = async (mm: string) => {
    await cropSizeTag(page).click();
    await width.fill(mm);
  };

  await test.step("il pulsante delle misure", async () => {
    await write("120");
    await cropSizeTag(page).click();
    await expect(sizeDialog(page)).toHaveCount(0);
    expect((await measures(page)).width).toBe(120);
  });
  await test.step("il palco", async () => {
    await write("110");
    await page.mouse.click(20, 400);
    await expect(sizeDialog(page)).toHaveCount(0);
    expect((await measures(page)).width).toBe(110);
  });
  await test.step("una maniglia", async () => {
    await write("90");
    await drag(page, corner(page, "in alto a destra"), 0, 40);
    // Il trascinamento in giù tocca appena la larghezza (il rettangolo è storto di 2,2°)
    expect(Math.abs((await measures(page)).width - 90)).toBeLessThanOrEqual(2);
  });
  await test.step("Applica", async () => {
    await write("100");
    await cropPanel(page).getByRole("button", { name: "Applica", exact: true }).click();
    await expect(cropHeading(page)).toHaveCount(0);
  });
  await printButton(page).click();
  await finished(page);
  const [sent] = await sentPages(page);
  expect(Math.abs(sent.width - 100 * PX_PER_MM), `larga ${sent.width} px`).toBeLessThanOrEqual(6);
});

test("ritaglio-misure-e-maniglie: le misure non coprono gli angoli di un rettangolo stretto", async ({ page }) => {
  await openPrint(page, { file: whiteOnWhite() });
  await openCrop(page, false);
  const NAMES = ["in alto a sinistra", "in alto a destra", "in basso a sinistra", "in basso a destra"];
  const boxes = () => Promise.all(NAMES.map(async (name) => (await corner(page, name).boundingBox())!));
  const expectClear = async (when: string) => {
    const tag = (await cropSizeTag(page).boundingBox())!;
    // Con l'anello di 3 px intorno
    const covered = (await boxes())
      .map((b) => ({ x: b.x - 3, y: b.y - 3, width: b.width + 6, height: b.height + 6 }))
      .map((b, i) => ({ name: NAMES[i], hit: b.x < tag.x + tag.width && b.x + b.width > tag.x && b.y < tag.y + tag.height && b.y + b.height > tag.y }))
      .filter((b) => b.hit);
    expect(covered, when).toEqual([]);
  };
  const size = async (label: string, mm: string) => {
    await cropSizeTag(page).click();
    await sizeDialog(page).getByRole("textbox", { name: label }).fill(mm);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
  };

  // Alto quanto la pagina e stretto: gli angoli stanno in alto e in basso
  await size("Larghezza", "30");
  expect(await measures(page)).toEqual({ width: 30, height: WHITE_PAGE_MM.height });
  await expectClear("alto e stretto");

  // Piccolo, trascinato in fondo alla pagina e poi in cima
  await size("Altezza", "40");
  const [a, , , d] = await boxes();
  const center = { x: (a.x + d.x + d.width) / 2, y: (a.y + d.y + d.height) / 2 };
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x, center.y + 400, { steps: 10 });
  await expectClear("in fondo");
  // Il punto più in basso è il bordo della pagina: da lì, poco più su
  const bottom = (await boxes())[2].y;
  await page.mouse.move(center.x, center.y, { steps: 4 });
  const start = (await boxes())[2].y;
  await page.mouse.move(center.x, center.y + bottom - start - 20, { steps: 4 });
  await expectClear("quasi in fondo");
  await page.mouse.move(center.x, center.y - 400, { steps: 10 });
  await expectClear("in cima");
  await page.mouse.up();
});

test("ritaglio-cerca-mentre-si-tocca: un comando durante la ricerca non perde i bordi trovati", async ({ page }) => {
  await installCropStops(page);
  const status = page.getByRole("region", { name: "Ritaglio della pagina" }).getByRole("status");
  const openSearching = async () => {
    await stopCropAt(page, "bordi");
    await cropButton(page).click();
    await waitCropStopped(page);
    await expect(status).toHaveText("Cerco i bordi del foglio…");
  };

  await openPrint(page, { file: crookedSheet() });
  await expect(cropButton(page)).toBeEnabled();
  await openSearching();
  await ratio(page, "1:1").click();
  await cropPanel(page).getByRole("button", { name: "90° a destra" }).click();
  await expect(status).toHaveText("Cerco i bordi del foglio…");
  const chosen = await measures(page);
  await releaseCrop(page);

  // I bordi ci sono, quello che si è scelto resta, e la riga non dice che la pagina è raddrizzata
  await expect(status).toHaveText(AVAILABLE);
  expect(await measures(page)).toEqual(chosen);
  expect(await straighten(page)).toBe(0);
  await backToEdges(page).click();
  await expect(status).toHaveText(FOUND);
  // La pagina è girata: il foglio è largo quanto era alto
  const turned = await measures(page);
  expect(Math.abs(turned.width - SHEET_MM.height)).toBeLessThanOrEqual(3);
  expect(Math.abs(turned.height - SHEET_MM.width)).toBeLessThanOrEqual(3);
  // Raddrizzata a mano in un altro modo, o di nuovo intera: la riga lo segue
  await slider(page).press("Home");
  await expect(status).toHaveText(AVAILABLE);
  await backToEdges(page).click();
  await expect(status).toHaveText(FOUND);
  await cropSizeTag(page).click();
  await sizeDialog(page).getByRole("button", { name: "Riparti dalla pagina intera" }).click();
  await expect(status).toHaveText(AVAILABLE);

  // Senza bordi lo dice, anche se si è già scelto qualcosa
  await openPrint(page, { file: whiteOnWhite() });
  await expect(cropButton(page)).toBeEnabled();
  await openSearching();
  await ratio(page, "1:1").click();
  await releaseCrop(page);
  await expect(status).toHaveText(NOT_FOUND);
  await expect(ratio(page, "1:1")).toHaveAttribute("aria-pressed", "true");
});

for (const [stop, when] of [
  ["jpeg", "mentre si prepara il JPEG"],
  ["riapertura", "mentre la pagina ritagliata si riapre"],
] as const) {
  test(`ritaglio-annulla-in-corsa: annullare ${when} lascia la pagina com'era, e un ritaglio riaperto resta aperto`, async ({ page }) => {
    await installCropStops(page);
    await openPrint(page, { file: crookedSheet() });
    const ways: [string, () => Promise<void>][] = [
      ["Annulla", () => titleBar(page).getByRole("button", { name: "Annulla", exact: true }).click()],
      ["Esc", () => page.keyboard.press("Escape")],
    ];
    for (const [name, leave] of ways) {
      await test.step(name, async () => {
        await openCrop(page, true);
        await ratio(page, "1:1").click();
        await stopCropAt(page, stop);
        await cropPanel(page).getByRole("button", { name: "Applica", exact: true }).click();
        await waitCropStopped(page);
        await stopCropAt(page, null);
        await leave();
        await expectUntouched(page);

        // Riaperto prima che il ritaglio annullato finisca
        await openCrop(page, true);
        await releaseCrop(page);
        await page.waitForTimeout(700);
        await expect(cropHeading(page)).toBeVisible();
        await page.keyboard.press("Escape");
        await expectUntouched(page);
      });
    }
    await printButton(page).click();
    await finished(page);
    expect((await sentPages(page)).map((p) => [p.width, p.height])).toEqual([[A4_300DPI.width, A4_300DPI.height]]);
  });
}

// ——— I criteri di T15 ———

test("ritaglio: le parti", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await openCrop(page, true);

  // La barra del titolo: Annulla al posto di Chiudi, il titolo e il documento
  await expect(titleBar(page).getByRole("button", { name: "Annulla", exact: true })).toBeVisible();
  await expect(titleBar(page).getByRole("button", { name: "Chiudi", exact: true })).toHaveCount(0);
  await expect(titleBar(page).getByRole("heading", { name: "Ritaglia la pagina 1", exact: true })).toBeVisible();
  await expect(titleBar(page).getByText("foglio.jpg", { exact: true })).toBeVisible();

  // Il palco: la pagina, le quattro maniglie, la misura e le scorciatoie
  const stage = page.getByRole("region", { name: "Ritaglio della pagina" });
  await expect(stage.getByRole("img", { name: /^La pagina da ritagliare/ })).toBeVisible();
  for (const name of ["in alto a sinistra", "in alto a destra", "in basso a sinistra", "in basso a destra"]) {
    await expect(corner(page, name)).toBeVisible();
  }
  await expect(cropSizeTag(page)).toHaveText(/^\d+ × \d+ mm, quasi A4$/);
  await expect(stage.getByText("Trascina gli angoli", { exact: true })).toBeVisible();
  for (const help of ["⇧ tiene le proporzioni", "↩ applica", "esc annulla"]) await expect(stage.getByText(help, { exact: true })).toBeVisible();

  // Il pannello
  const panel = cropPanel(page);
  await expect(panel.getByRole("group", { name: "Proporzioni" }).getByRole("button")).toHaveText(["Libero", "A4", "10×15", "1:1"]);
  await expect(ratio(page, "A4")).toHaveAttribute("aria-pressed", "true");
  for (const name of ["90° a sinistra", "90° a destra"]) {
    // Solo l'icona, intera: 16 px
    expect((await panel.getByRole("button", { name }).locator("svg").boundingBox())?.width, name).toBe(16);
  }
  await expect(slider(page)).toHaveAttribute("aria-valuetext", (await straightenValue(page).textContent())!);
  for (const tick of ["−15°", "0°", "+15°"]) await expect(panel.getByText(tick, { exact: true })).toBeVisible();
  // Gli estremi del cursore sono quelli scritti sotto
  await slider(page).press("End");
  await expect(straightenValue(page)).toHaveText("+15,0°");
  await slider(page).press("Home");
  await expect(straightenValue(page)).toHaveText("−15,0°");
  await expect(backToEdges(page)).toBeVisible();
  await expect(panel.getByRole("button", { name: "Annulla", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Applica", exact: true })).toBeVisible();
});

test("ritaglio: annulla", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  const ways: [string, () => Promise<void>][] = [
    ["Annulla in alto", () => titleBar(page).getByRole("button", { name: "Annulla", exact: true }).click()],
    ["Annulla in basso", () => cropPanel(page).getByRole("button", { name: "Annulla", exact: true }).click()],
    ["Esc", () => page.keyboard.press("Escape")],
  ];
  for (const [name, leave] of ways) {
    await test.step(name, async () => {
      await openCrop(page, true);
      await ratio(page, "1:1").click();
      await leave();
      await expectUntouched(page);
    });
  }
  await printButton(page).click();
  await finished(page);
  expect((await sentPages(page)).map((p) => [p.width, p.height])).toEqual([[A4_300DPI.width, A4_300DPI.height]]);
});

test("ritaglio: applica", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  const apply: [string, () => Promise<void>][] = [
    ["Applica", () => cropPanel(page).getByRole("button", { name: "Applica", exact: true }).click()],
    // Invio vale anche con il fuoco su una maniglia, appena trascinata
    ["Invio", () => page.keyboard.press("Enter")],
  ];
  let size = { width: 0, height: 0 };
  for (const [name, confirm] of apply) {
    await test.step(name, async () => {
      await open(page);
      await ratio(page, "1:1").click();
      await corner(page, "in basso a destra").press("ArrowLeft");
      size = await measures(page);
      expect(Math.abs(size.width - size.height)).toBeLessThanOrEqual(1);
      await confirm();
      await expect(cropHeading(page)).toHaveCount(0);
      await expect(cropButton(page)).toBeVisible();
    });
  }
  // La pagina stampata è quella ritagliata, quadrata
  await printButton(page).click();
  await finished(page);
  const [sent] = await sentPages(page);
  expect(Math.abs(sent.width - size.width * PX_PER_MM)).toBeLessThanOrEqual(6);
  expect(Math.abs(sent.height - size.height * PX_PER_MM)).toBeLessThanOrEqual(6);
});

test("ritaglio: bordi", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await openCrop(page, true);
  const status = page.getByRole("region", { name: "Ritaglio della pagina" }).getByRole("status");
  const angle = Math.abs(await straighten(page)).toFixed(1).replace(".", ",");
  await expect(status).toHaveText(`Bordi trovati e raddrizzati di ${angle}°`);

  await openPrint(page, { file: whiteOnWhite() });
  await openCrop(page, false);
  await expect(status).toHaveText(NOT_FOUND);
  // Senza bordi non c'è dove tornare, ma si può applicare lo stesso
  await expect(backToEdges(page)).toHaveCount(0);
  await expect(cropPanel(page).getByRole("button", { name: "Applica", exact: true })).toBeEnabled();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // I colori dei controlli passano da un tema all'altro in 150 ms
    await expect.poll(() => leggibilita(page, page.getByRole("main")), { message: scheme }).toEqual([]);
  }
});

test("ritaglio: tastiera", async ({ page }) => {
  await openPrint(page, { file: crookedSheet() });
  await openCrop(page, true);
  await ratio(page, "Libero").click();
  const start = await measures(page);

  // Le frecce muovono la maniglia di un millimetro
  const handle = corner(page, "in basso a destra");
  for (let i = 0; i < 20; i++) await handle.press("ArrowLeft");
  await expect.poll(() => measures(page)).toEqual({ width: start.width - 20, height: start.height });
  const free = await measures(page);

  // Con Maiusc le proporzioni restano: cambia anche l'altezza
  for (let i = 0; i < 3; i++) await handle.press("Shift+ArrowLeft");
  const kept = await measures(page);
  expect(kept.width).toBeLessThan(free.width - 10);
  expect(Math.abs(kept.width / kept.height - free.width / free.height)).toBeLessThanOrEqual(0.01);

  // Anche trascinando
  await page.keyboard.down("Shift");
  await drag(page, handle, -60, 0);
  await page.keyboard.up("Shift");
  const dragged = await measures(page);
  expect(dragged.width).toBeLessThan(kept.width);
  expect(Math.abs(dragged.width / dragged.height - free.width / free.height)).toBeLessThanOrEqual(0.01);

  // E un lato, con le frecce
  await page.getByRole("button", { name: /^Lato in alto/ }).press("ArrowDown");
  expect((await measures(page)).height).toBe(dragged.height - 1);
});
