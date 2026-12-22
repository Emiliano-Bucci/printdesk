// Salva in Documenti (lotto 3, T4). Dal lotto 6 (T4) il salvataggio sta
// nella scheda Salva del pannello dell'editor e il pulsante "Salva in
// Documenti" dell'intestazione non c'è più: i casi del lotto 3 (le pagine
// mandate a save_pages, il documento nuovo in cima a Documenti, l'errore)
// sono in e2e/editor-out.spec.ts, con la scheda.
//
// Qui resta quello che vale prima e dopo il lotto 6: senza pagine ritagliate,
// e dopo un ritaglio annullato con Esc, l'intestazione dell'editor non ha
// "Salva in Documenti" e niente chiama save_pages.
//
// E le righe delle schede Salva e Condividi come nelle tavole
// cp/editor-salva.html e cp/editor-condividi.html (contro-proposta, T14).
import type { Locator, Page } from "@playwright/test";
import { MAX_SAVED_PAGES } from "../src/api";
import { angolo, angoloInAnteprima, apriCondividi, apriSalva, apriScansione, apriScheda, CARTA_STESA, conCartaStesa, conPagineStese, fotoSegnata, giraPagina, pagineUscite, pannello, quarti, ritagliaPagina, SCANSIONE, scheda, tieniBuste, type Uscita } from "./aiuti/salva";
import { backend, expect, makePdf, openApp, openPrint, printButton, test } from "./fixtures";
import { cropButton, cropHeading, cropSize, openCrop } from "./aiuti/ritaglio";

const SAVE = "Salva in Documenti";

const relazione = () => ({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });

/** L'intestazione dell'editor: il nome del documento, cosa contiene, Chiudi */
const docHead = (page: Page) =>
  page.getByRole("main").locator("header").filter({ has: page.getByRole("heading", { level: 2 }) });

const saveCalls = (page: Page) => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "save_pages").length);

test("salva-in-documenti-non-nell-intestazione-senza-ritaglio: senza pagine ritagliate, anche dopo un ritaglio annullato, l'intestazione non ha Salva in Documenti", async ({
  page,
}) => {
  await openPrint(page, { file: relazione() });
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  await expect(docHead(page)).toBeVisible();
  await expect(docHead(page).getByRole("button", { name: SAVE, exact: true })).toHaveCount(0);

  // Un ritaglio annullato con Esc non conta
  await openCrop(page);
  await page.keyboard.press("Escape");
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();
  await expect(docHead(page).getByRole("button", { name: SAVE, exact: true })).toHaveCount(0);

  // Niente è stato salvato
  expect(await saveCalls(page)).toBe(0);
});

// ——— Le righe di Salva e Condividi (contro-proposta, T14) ———

const gruppo = (radice: Locator, nome: string) => radice.getByRole("group", { name: nome, exact: true });
/** Le scelte di un gruppo, in ordine, e quella premuta */
async function expectScelte(radice: Locator, nome: string, scelte: string[], premuta: string) {
  await expect(gruppo(radice, nome).getByRole("button")).toHaveText(scelte);
  await expect(gruppo(radice, nome).getByRole("button", { pressed: true })).toHaveText([premuta]);
}
/** Il pulsante sta in fondo alla colonna: a 16 px dal bordo, come nella tavola */
async function expectInFondo(page: Page, pulsante: Locator) {
  const lato = (await pannello(page).boundingBox())!;
  const box = (await pulsante.boundingBox())!;
  expect(Math.round(lato.y + lato.height - (box.y + box.height)), "il pulsante è in fondo").toBe(16);
}
/** Le etichette delle righe, dall'alto in basso */
async function expectInOrdine(locators: Locator[]) {
  const alti: number[] = [];
  for (const l of locators) alti.push((await l.boundingBox())!.y);
  expect(alti, "dall'alto in basso").toEqual([...alti].sort((a, b) => a - b));
}

const ORDINE_COLONNA = "Si salvano tutte le pagine, nell'ordine della colonna.";
const NON_SI_TORNA = "L'originale in Documenti diventa questo documento. Non si torna indietro.";

// T14/AC1
test("salva: le righe", async ({ page }) => {
  await apriSalva(page);
  const salva = scheda(page, "Salva");
  await expectScelte(salva, "Dove", ["In Documenti", "In una cartella"], "In Documenti");
  await expectScelte(salva, "Formato", ["PDF", "JPEG"], "PDF");
  await expectScelte(salva, "Con il ritaglio", ["Nuovo", "Sostituisci"], "Nuovo");
  await expect(salva.getByText("La pagina 1 è ritagliata", { exact: true })).toBeVisible();
  await expect(gruppo(salva, "Con il ritaglio")).toHaveAccessibleDescription("La pagina 1 è ritagliata");
  const nota = salva.getByText(ORDINE_COLONNA, { exact: true });
  await expect(nota).toBeVisible();
  await expect(salva.getByText(NON_SI_TORNA, { exact: true })).toHaveCount(0);
  const pulsante = salva.getByRole("button", { name: "Salva in Documenti", exact: true });
  await expect(pulsante).toBeEnabled();
  await expectInOrdine([gruppo(salva, "Dove"), gruppo(salva, "Formato"), gruppo(salva, "Con il ritaglio"), nota, pulsante]);
  await expectInFondo(page, pulsante);
});

// T14/AC1: l'aiuto dice quali pagine sono ritagliate, e senza ritagli la riga non c'è
test("salva: le righe, con più pagine ritagliate e senza ritagli", async ({ page }) => {
  await apriScansione(page);
  await apriScheda(page, "Salva");
  await expect(gruppo(scheda(page, "Salva"), "Formato")).toBeVisible();
  await expect(gruppo(scheda(page, "Salva"), "Con il ritaglio")).toHaveCount(0);

  await ritagliaPagina(page);
  await page.getByRole("region", { name: "Pagine" }).getByRole("button", { name: "Mostra la pagina 3", exact: true }).click();
  await ritagliaPagina(page);
  await expect(scheda(page, "Salva").getByText("Le pagine 1, 3 sono ritagliate", { exact: true })).toBeVisible();
});

// ——— L'ordine della colonna: quello che esce è quello che si stampa ———
//
// Le pagine di prova hanno contenuti diversi, quindi JPEG di lunghezza diversa:
// prima si salva con la colonna com'è, poi riordinata, e le lunghezze (con le
// misure) dicono quale pagina è finita in ogni posto.

const colonna = (page: Page) => page.getByRole("region", { name: "Pagine" });
/** Porta la pagina `n` in cima alla colonna, dalla sua maniglia */
async function inCima(page: Page, n: number) {
  await colonna(page).getByRole("button", { name: `Sposta la pagina ${n}`, exact: true }).focus();
  await page.keyboard.press("Home");
  await expect(colonna(page).getByText(new RegExp(`^Pagina ${n} spostata al posto 1 di `))).toBeAttached();
}
type Parte = { width?: number; height?: number; bytes: number };
const impronta = (parti: Parte[]) => parti.map((p) => `${p.width}x${p.height}, ${p.bytes} byte`);
/** Preme il pulsante della scheda e aspetta la busta numero `n` del finto backend: le impronte delle sue pagine */
async function esce(page: Page, nome: "Salva" | "Condividi", pulsante: string, dove: "savedPages" | "replacedPages" | "exported" | "shared", n = 1) {
  await scheda(page, nome).getByRole("button", { name: pulsante, exact: true }).click();
  await expect.poll(async () => (await backend(page, dove)).length, { timeout: 30_000 }).toBe(n);
  await expect(scheda(page, nome).getByRole("button", { name: pulsante, exact: true })).toBeEnabled();
  return impronta(((await backend(page, dove))[n - 1] as unknown as { pages: Parte[] }).pages);
}
/** Le tre pagine si distinguono: senza, l'ordine non si vedrebbe */
function expectDiverse(pagine: string[]) {
  expect(pagine).toHaveLength(3);
  expect(new Set(pagine).size, `pagine tutte diverse: ${pagine.join(" | ")}`).toBe(3);
}

test("salva: l'ordine della colonna, con una pagina ritagliata, una ruotata e una esclusa, come nuovo e sostituendo", async ({ page }) => {
  test.slow();
  await apriScansione(page);
  await ritagliaPagina(page);
  await apriScheda(page, "Salva");
  const prima = await esce(page, "Salva", "Salva in Documenti", "savedPages");
  expectDiverse(prima);
  const [uno, , tre] = prima;
  await tieniBuste(page);
  await scheda(page, "Salva").getByRole("button", { name: "Salva in Documenti", exact: true }).click();
  const [, dritta] = await pagineUscite(page, 1);

  // La colonna: 3, 1, 2 con la 1 esclusa dalla stampa e la 2 girata. Si salvano tutte
  await giraPagina(page, 2, "destra");
  await inCima(page, 3);
  await colonna(page).getByRole("checkbox", { name: "Stampa la pagina 1", exact: true }).uncheck();
  await expect(scheda(page, "Salva").getByText(ORDINE_COLONNA, { exact: true })).toBeVisible();
  // L'aiuto parla dei numeri della colonna, che seguono la pagina
  await expect(scheda(page, "Salva").getByText("La pagina 1 è ritagliata", { exact: true })).toBeVisible();
  /** 3, 1 come prima e la 2 girata, ultima */
  const expectOrdine = async (uscite: string[], busta: number) => {
    expect(uscite.slice(0, 2)).toEqual([tre, uno]);
    const girata = (await pagineUscite(page, busta))[2];
    expect([girata.width, girata.height]).toEqual([dritta.height, dritta.width]);
    expect(quarti(dritta, girata), "la pagina 2, girata a destra").toBe(1);
  };
  const nuovo = await esce(page, "Salva", "Salva in Documenti", "savedPages", 3);
  await expectOrdine(nuovo, 2);
  // Con un ritaglio il nome dice quello, anche se le pagine sono riordinate
  expect((await backend(page, "savedPages"))[2].name).toBe(`${SCANSIONE} ritagliato`);

  await gruppo(scheda(page, "Salva"), "Con il ritaglio").getByRole("button", { name: "Sostituisci", exact: true }).click();
  const sostituito = await esce(page, "Salva", "Sostituisci in Documenti", "replacedPages");
  await expectOrdine(sostituito, 3);
  // Una seconda volta esce la stessa cosa: niente si gira due volte
  expect(await esce(page, "Salva", "Sostituisci in Documenti", "replacedPages", 2)).toEqual(sostituito);
});

test("salva: l'ordine della colonna, in una cartella e condividendo: il PDF riordinato non parte com'era", async ({ page }) => {
  test.slow();
  await openPrint(page, { file: relazione() });
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  // Le tre pagine nell'ordine del documento, in JPEG
  await apriScheda(page, "Condividi");
  await gruppo(scheda(page, "Condividi"), "Formato").getByRole("button", { name: "JPEG", exact: true }).click();
  const prima = await esce(page, "Condividi", "Condividi", "shared");
  expectDiverse(prima);
  const [uno, due, tre] = prima;

  await inCima(page, 3);
  await gruppo(scheda(page, "Condividi"), "Formato").getByRole("button", { name: "PDF", exact: true }).click();
  expect(await esce(page, "Condividi", "Condividi", "shared", 2)).toEqual([tre, uno, due]);

  await apriScheda(page, "Salva");
  await gruppo(scheda(page, "Salva"), "Dove").getByRole("button", { name: "In una cartella", exact: true }).click();
  expect(await esce(page, "Salva", "Scegli dove salvare", "exported")).toEqual([tre, uno, due]);

  // Rimessa in ordine, torna a partire il file com'è
  await inCima(page, 2);
  await inCima(page, 1);
  await scheda(page, "Salva").getByRole("button", { name: "Scegli dove salvare", exact: true }).click();
  await expect.poll(async () => (await backend(page, "exported")).length, { timeout: 30_000 }).toBe(2);
  expect((await backend(page, "exported"))[1].pages.map((p) => p.kind)).toEqual(["pdf"]);
});

test("salva: l'ordine della colonna, con le pagine di due file mescolate", async ({ page }) => {
  test.slow();
  await openPrint(page, { file: { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(2) } });
  // Un'immagine più piccola, dopo le due pagine del PDF
  const foto = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 600;
    c.height = 400;
    c.getContext("2d")!.fillRect(0, 0, 300, 200);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator('input[type="file"][aria-label="Aggiungi un file"]').setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: Buffer.from(foto, "base64") });
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  await apriScheda(page, "Salva");
  const prima = await esce(page, "Salva", "Salva in Documenti", "savedPages");
  expectDiverse(prima);
  await inCima(page, 3);
  await inCima(page, 2);
  expect(await esce(page, "Salva", "Salva in Documenti", "savedPages", 2)).toEqual([prima[1], prima[2], prima[0]]);
});

// ——— Le pagine girate escono girate ———

/** Preme il pulsante della scheda e legge la busta numero `n` */
async function pagineDa(page: Page, nome: "Salva" | "Condividi", pulsante: string, n: number) {
  const bottone = scheda(page, nome).getByRole("button", { name: pulsante, exact: true });
  await bottone.click();
  const uscite = await pagineUscite(page, n);
  await expect(bottone).toBeEnabled();
  return uscite;
}
const misure = (p: Uscita) => [p.width, p.height];
const formato = (page: Page, nome: "Salva" | "Condividi", quale: "PDF" | "JPEG") =>
  gruppo(scheda(page, nome), "Formato").getByRole("button", { name: quale, exact: true }).click();
const apriStampa = (page: Page) => pannello(page).getByRole("tab", { name: "Stampa", exact: true }).click();
const inCartella = (page: Page) => gruppo(scheda(page, "Salva"), "Dove").getByRole("button", { name: "In una cartella", exact: true }).click();

test("salva: le pagine girate di 90° e di 180° escono girate, anche salvando due volte", async ({ page }) => {
  test.slow();
  await openPrint(page, { file: relazione() });
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  await tieniBuste(page);
  await apriScheda(page, "Salva");
  const prima = await pagineDa(page, "Salva", "Salva in Documenti", 1);

  await giraPagina(page, 2, "destra", 2);
  await giraPagina(page, 3, "sinistra");
  await giraPagina(page, 1, "destra");
  const foglio = page.getByRole("main").getByRole("img", { name: /^La pagina 1 sul foglio/ });
  await expect(foglio).toBeVisible();
  for (const n of [2, 3]) {
    const ora = await pagineDa(page, "Salva", "Salva in Documenti", n);
    expect(ora.map((p, i) => quarti(prima[i], p)), `salvataggio ${n}`).toEqual([1, 2, 3]);
    expect(misure(ora[0])).toEqual([prima[0].height, prima[0].width]);
    expect(misure(ora[1]), "a 180° le misure non cambiano").toEqual(misure(prima[1]));
    expect(misure(ora[2])).toEqual([prima[2].height, prima[2].width]);
  }
});

test("salva: girata e ritagliata, in tutti e due gli ordini, si gira una volta sola", async ({ page }) => {
  test.slow();
  await openApp(page);
  const foto = await fotoSegnata(page, "foto.png", 600, 800);
  await openPrint(page, { file: foto });
  await page.locator('input[type="file"][aria-label="Aggiungi un file"]').setInputFiles([foto, foto]);
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  await tieniBuste(page);
  await apriScheda(page, "Salva");
  const prima = await pagineDa(page, "Salva", "Salva in Documenti", 1);

  // La 1 ritagliata e poi girata, la 2 girata e poi ritagliata, la 3 girata, ritagliata e girata ancora
  await ritagliaPagina(page);
  await giraPagina(page, 1, "destra");
  await giraPagina(page, 2, "destra");
  await ritagliaPagina(page);
  await giraPagina(page, 3, "destra");
  await ritagliaPagina(page);
  await giraPagina(page, 3, "destra");
  // Il ritaglio della 3 è steso: il foglio lo gira da solo, e l'ultimo giro parte da lì
  await expect.poll(() => angoloInAnteprima(page)).toBe(3);
  const ora = await pagineDa(page, "Salva", "Salva in Documenti", 2);
  expect(ora.map((p, i) => quarti(prima[i], p))).toEqual([1, 1, 3]);
  expect(angolo(ora[2].griglia), "come nell'anteprima").toBe(3);
  expect(ora.map((p) => p.width > p.height)).toEqual([true, true, true]);
});

for (const { nome, pulsante, dove } of [
  { nome: "Salva", pulsante: "Scegli dove salvare", dove: "exported" },
  { nome: "Condividi", pulsante: "Condividi", dove: "shared" },
] as const) {
  test(`${nome.toLowerCase()}: con una pagina girata il PDF non parte com'era, e rimessa dritta sì`, async ({ page }) => {
    test.slow();
    await openPrint(page, { file: relazione() });
    await expect(printButton(page)).toHaveText("Stampa 3 pagine");
    await tieniBuste(page);
    await apriScheda(page, nome);
    if (nome === "Salva") await inCartella(page);
    await formato(page, nome, "JPEG");
    const prima = await pagineDa(page, nome, pulsante, 1);

    await formato(page, nome, "PDF");
    await giraPagina(page, 2, "destra", 2);
    const ora = await pagineDa(page, nome, pulsante, 2);
    expect(ora.map((p, i) => quarti(prima[i], p))).toEqual([0, 2, 0]);

    await giraPagina(page, 2, "sinistra", 2);
    await scheda(page, nome).getByRole("button", { name: pulsante, exact: true }).click();
    await expect.poll(async () => (await backend(page, dove)).length, { timeout: 30_000 }).toBe(3);
    const ultima = (await backend(page, dove))[2] as unknown as { pages: { kind: string; data?: string }[] };
    expect(ultima.pages).toHaveLength(1);
    expect(ultima.pages[0].data, "i byte del file di partenza").toBe(makePdf(3).toString("base64"));
  });
}

// La stampa gira da sola una pagina orizzontale su un foglio verticale: una
// pagina non toccata esce com'è, una girata dall'utente esce come la mostra
// l'anteprima, quindi con la rotazione automatica più la sua
test("salva: una foto orizzontale non toccata esce com'è, girata esce come nell'anteprima", async ({ page }) => {
  test.slow();
  await openApp(page);
  await openPrint(page, { file: await fotoSegnata(page, "foto.png", 600, 400) });
  await tieniBuste(page);
  await apriScheda(page, "Salva");
  const [prima] = await pagineDa(page, "Salva", "Salva in Documenti", 1);
  expect(misure(prima)).toEqual([600, 400]);
  expect(angolo(prima.griglia), "il segno nero resta in alto a sinistra").toBe(0);
  await expect.poll(() => angoloInAnteprima(page), "sul foglio la stampa la gira").toBe(1);

  // Raddrizzata, poi girata di 270° e di 180°
  for (const [i, giri] of [0, 3, 2].entries()) {
    await giraPagina(page, 1, "sinistra");
    await expect.poll(() => angoloInAnteprima(page)).toBe(giri);
    const [ora] = await pagineDa(page, "Salva", "Salva in Documenti", i + 2);
    expect(quarti(prima, ora)).toBe(giri);
    expect(angolo(ora.griglia), "come nell'anteprima").toBe(giri);
    expect(misure(ora)).toEqual(giri % 2 ? [400, 600] : [600, 400]);
  }
  // Il quarto giro la rimette com'era: di nuovo non toccata
  await giraPagina(page, 1, "sinistra");
  const [ultima] = await pagineDa(page, "Salva", "Salva in Documenti", 5);
  expect(quarti(prima, ultima)).toBe(0);
});

test("salva: una foto orizzontale ritagliata e poi raddrizzata esce dritta", async ({ page }) => {
  test.slow();
  await openApp(page);
  await openPrint(page, { file: await fotoSegnata(page, "foto.png", 600, 400) });
  await tieniBuste(page);
  await ritagliaPagina(page);
  await apriScheda(page, "Salva");
  const [prima] = await pagineDa(page, "Salva", "Salva in Documenti", 1);
  expect(prima.width).toBeGreaterThan(prima.height);
  await giraPagina(page, 1, "sinistra");
  await expect.poll(() => angoloInAnteprima(page)).toBe(0);
  const [ora] = await pagineDa(page, "Salva", "Salva in Documenti", 2);
  expect(quarti(prima, ora)).toBe(0);
  expect(misure(ora)).toEqual(misure(prima));
});

test("ritaglio: una foto orizzontale raddrizzata si apre dritta, e ritagliata resta dritta", async ({ page }) => {
  test.slow();
  await openApp(page);
  await openPrint(page, { file: await fotoSegnata(page, "foto.png", 600, 400) });
  await expect.poll(() => angoloInAnteprima(page), "sul foglio la stampa la gira").toBe(1);
  await giraPagina(page, 1, "sinistra");
  await expect.poll(() => angoloInAnteprima(page)).toBe(0);

  await openCrop(page);
  const aperta = await cropSize(page);
  expect(aperta.width, "larga come si vede nell'anteprima").toBeGreaterThan(aperta.height);
  await page.getByRole("button", { name: "Applica", exact: true }).click();
  await expect(cropButton(page)).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => angoloInAnteprima(page)).toBe(0);

  await tieniBuste(page);
  await apriScheda(page, "Salva");
  const [ora] = await pagineDa(page, "Salva", "Salva in Documenti", 1);
  expect(ora.width).toBeGreaterThan(ora.height);
  expect(angolo(ora.griglia)).toBe(0);
});

test("ritaglio: una foto orizzontale capovolta, girata finché è dritta, resta dritta anche ritagliata", async ({ page }) => {
  await openApp(page);
  await openPrint(page, { file: await fotoSegnata(page, "foto.png", 600, 400) });
  await giraPagina(page, 1, "destra");
  await expect.poll(() => angoloInAnteprima(page), "il quarto del foglio più quello a mano").toBe(2);
  await ritagliaPagina(page);
  await expect.poll(() => angoloInAnteprima(page)).toBe(2);
});

test("salva: riordinato o girato, il documento nuovo si chiama «modificato»", async ({ page }) => {
  test.slow();
  await apriScansione(page);
  await apriScheda(page, "Salva");
  const nome = async (n: number) => {
    await esce(page, "Salva", "Salva in Documenti", "savedPages", n);
    return (await backend(page, "savedPages"))[n - 1].name;
  };
  expect(await nome(1), "com'è").toBe(SCANSIONE);
  await giraPagina(page, 2, "destra");
  expect(await nome(2), "con una pagina girata").toBe(`${SCANSIONE} modificato`);
  await giraPagina(page, 2, "sinistra");
  expect(await nome(3), "rimessa dritta").toBe(SCANSIONE);
  await inCima(page, 3);
  expect(await nome(4), "riordinata").toBe(`${SCANSIONE} modificato`);
});

test("salva: una pagina orizzontale tra altre verticali segue l'anteprima, anche cambiando carta", async ({ page }) => {
  test.slow();
  await conCartaStesa(page);
  await openPrint(page, { file: { ...relazione(), buffer: conPagineStese(makePdf(3), [2]) } });
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  await tieniBuste(page);
  await apriScheda(page, "Salva");
  const prima = await pagineDa(page, "Salva", "Salva in Documenti", 1);
  expect(prima.map((p) => p.width > p.height)).toEqual([false, true, false]);

  // Sull'A4 verticale la 2 raddrizzata torna com'era nel file, la 1 fa solo il suo quarto
  await giraPagina(page, 2, "sinistra");
  await giraPagina(page, 1, "destra");
  const verticale = await pagineDa(page, "Salva", "Salva in Documenti", 2);
  expect(verticale.map((p, i) => quarti(prima[i], p))).toEqual([1, 0, 0]);
  expect(verticale.map((p) => p.width > p.height)).toEqual([true, true, false]);

  // Su un foglio steso la stampa gira la 1 e la 3 invece della 2: la 3, non toccata, resta com'è
  await apriStampa(page);
  await pannello(page).getByRole("button", { name: /^Carta\b/ }).click();
  await pannello(page).getByLabel("Formato").selectOption(CARTA_STESA.keyword);
  await apriScheda(page, "Salva");
  const steso = await pagineDa(page, "Salva", "Salva in Documenti", 3);
  expect(steso.map((p, i) => quarti(prima[i], p))).toEqual([2, 3, 0]);
  expect(steso.map((p) => p.width > p.height)).toEqual([false, false, false]);
});

// Un PDF più lungo di quanto si rende (MAX_SAVED_PAGES) esce solo com'è, quindi
// non riordinato né girato: il messaggio dice perché e come rimediare, e il rimedio funziona
const LUNGO = MAX_SAVED_PAGES + 1;
const lungo = () => ({ name: "lungo.pdf", mimeType: "application/pdf", buffer: makePdf(LUNGO) });
const FUORI = [
  { nome: "Salva", pulsante: "Scegli dove salvare", dove: "exported", salvano: "salvano", salvare: "salvare" },
  { nome: "Condividi", pulsante: "Condividi", dove: "shared", salvano: "condividono", salvare: "condividere" },
] as const;

for (const { nome, pulsante, dove, salvano, salvare } of FUORI) {
  test(`${nome.toLowerCase()}: un PDF lungo riordinato dice la causa e come rimediare`, async ({ page }) => {
    test.slow();
    const apri = async () => {
      await apriScheda(page, nome);
      if (nome === "Salva") await gruppo(scheda(page, nome), "Dove").getByRole("button", { name: "In una cartella", exact: true }).click();
    };
    const premi = () => scheda(page, nome).getByRole("button", { name: pulsante, exact: true }).click();
    const errore = scheda(page, nome).getByRole("alert");
    const limite = (causa: string) => `${causa} se ne ${salvano} al massimo ${MAX_SAVED_PAGES} alla volta. Per ${salvare} il file com'è, `;
    const riordina = "vai in Stampa e premi Tutte nella riga Pagine: le pagine tornano in ordine";
    const causa = limite("Con le pagine riordinate") + riordina;

    await openPrint(page, { file: lungo() });
    await expect(printButton(page)).toHaveText(`Stampa ${LUNGO} pagine`, { timeout: 20_000 });
    await inCima(page, 2);
    await apri();
    await premi();
    await expect(errore).toHaveText(`${causa}.`);

    // Con una pagina esclusa il rimedio la rimette in stampa: lo si dice
    await colonna(page).getByRole("checkbox", { name: "Stampa la pagina 3", exact: true }).uncheck();
    await premi();
    await expect(errore).toHaveText(`${causa}, e in stampa anche quelle escluse.`);
    expect(await backend(page, dove)).toHaveLength(0);

    // Si fa quello che dice il messaggio: il file parte com'è
    await pannello(page).getByRole("tab", { name: "Stampa", exact: true }).click();
    await gruppo(pannello(page), "Pagine").getByRole("button", { name: "Tutte", exact: true }).click();
    await expect(printButton(page)).toHaveText(`Stampa ${LUNGO} pagine`);
    await apri();
    await premi();
    await expect.poll(async () => (await backend(page, dove)).length).toBe(1);
    expect(((await backend(page, dove))[0] as unknown as { pages: { kind: string }[] }).pages.map((p) => p.kind)).toEqual(["pdf"]);
    await expect(errore).toHaveCount(0);

    // Una pagina girata: un'altra causa, un altro rimedio
    await giraPagina(page, 1, "destra");
    await premi();
    await expect(errore).toHaveText(`${limite("Con la pagina 1 girata")}rimettila com'era con i pulsanti Ruota sopra l'anteprima.`);
    // Tutte e due le cause, e più pagine girate
    await giraPagina(page, 4, "sinistra");
    await inCima(page, 2);
    await premi();
    await expect(errore).toHaveText(
      `${limite("Con le pagine riordinate e le pagine 1, 4 girate")}rimettile com'erano con i pulsanti Ruota sopra l'anteprima, poi ${riordina}.`,
    );
    await giraPagina(page, 1, "sinistra");
    await giraPagina(page, 4, "destra");
    await premi();
    await expect(errore).toHaveText(`${causa}.`);
    expect(await backend(page, dove)).toHaveLength(1);
  });
}

// Raddrizzata, la pagina torna com'era nel file: non c'è niente da rendere
for (const { nome, pulsante, dove, salvano, salvare } of FUORI) {
  test(`${nome.toLowerCase()}: un PDF lungo con una pagina orizzontale raddrizzata parte com'è`, async ({ page }) => {
    test.slow();
    const buffer = conPagineStese(makePdf(LUNGO), [1]);
    await openPrint(page, { file: { ...lungo(), buffer } });
    await expect(printButton(page)).toHaveText(`Stampa ${LUNGO} pagine`, { timeout: 20_000 });
    await apriScheda(page, nome);
    if (nome === "Salva") await inCartella(page);
    const premi = () => scheda(page, nome).getByRole("button", { name: pulsante, exact: true }).click();
    const errore = scheda(page, nome).getByRole("alert");
    await giraPagina(page, 1, "sinistra");
    await premi();
    await expect.poll(async () => (await backend(page, dove)).length, { timeout: 30_000 }).toBe(1);
    const { pages } = (await backend(page, dove))[0] as unknown as { pages: { data?: string }[] };
    expect(pages).toHaveLength(1);
    expect(pages[0].data, "i byte del file di partenza").toBe(buffer.toString("base64"));
    await expect(errore).toHaveCount(0);

    await giraPagina(page, 1, "sinistra");
    await premi();
    await expect(errore).toHaveText(
      `Con la pagina 1 girata se ne ${salvano} al massimo ${MAX_SAVED_PAGES} alla volta. Per ${salvare} il file com'è, rimettila com'era con i pulsanti Ruota sopra l'anteprima.`,
    );
  });
}

// Con un ritaglio l'ordine non c'entra: resta il messaggio del numero di pagine
test("salva: un PDF lungo riordinato e ritagliato dice solo quante pagine", async ({ page }) => {
  test.slow();
  await openPrint(page, { file: lungo() });
  await expect(printButton(page)).toHaveText(`Stampa ${LUNGO} pagine`, { timeout: 20_000 });
  await ritagliaPagina(page);
  await inCima(page, 2);
  await apriScheda(page, "Salva");
  await gruppo(scheda(page, "Salva"), "Dove").getByRole("button", { name: "In una cartella", exact: true }).click();
  await scheda(page, "Salva").getByRole("button", { name: "Scegli dove salvare", exact: true }).click();
  await expect(scheda(page, "Salva").getByRole("alert")).toHaveText(`Si salvano al massimo ${MAX_SAVED_PAGES} pagine alla volta.`);
});

// T14/AC2
test("salva: sostituisci l'originale", async ({ page }) => {
  await apriSalva(page);
  const salva = scheda(page, "Salva");
  await gruppo(salva, "Con il ritaglio").getByRole("button", { name: "Sostituisci", exact: true }).click();
  await expectScelte(salva, "Con il ritaglio", ["Nuovo", "Sostituisci"], "Sostituisci");
  const avviso = salva.getByText(NON_SI_TORNA, { exact: true });
  await expect(avviso).toBeVisible();
  // Il rosso di segnale (`--segnale` delle tavole)
  await expect(avviso).toHaveCSS("color", "rgb(181, 58, 10)");
  await expect(salva.getByRole("button", { name: "Salva in Documenti", exact: true })).toHaveCount(0);
  const pulsante = salva.getByRole("button", { name: "Sostituisci in Documenti", exact: true });
  await expect(pulsante).toBeEnabled();
  await expectInFondo(page, pulsante);

  await gruppo(salva, "Con il ritaglio").getByRole("button", { name: "Nuovo", exact: true }).click();
  await expect(avviso).toHaveCount(0);
  await expect(salva.getByRole("button", { name: "Salva in Documenti", exact: true })).toBeEnabled();
  // Scegliere non salva niente
  expect(await backend(page, "replacedPages")).toHaveLength(0);
  expect(await saveCalls(page)).toBe(0);
});

// T14/AC3
test("condividi: le righe", async ({ page }) => {
  await apriCondividi(page);
  const condividi = scheda(page, "Condividi");
  await expectScelte(condividi, "Formato", ["PDF", "JPEG"], "PDF");
  await expect(condividi.getByRole("group")).toHaveCount(1);
  const nota = condividi.getByText("Si apre il pannello di condivisione del Mac: AirDrop, Mail, Messaggi e le altre app.", { exact: true });
  await expect(nota).toBeVisible();
  const pulsante = condividi.getByRole("button", { name: "Condividi", exact: true });
  await expect(pulsante).toBeEnabled();
  await expectInOrdine([gruppo(condividi, "Formato"), nota, pulsante]);
  await expectInFondo(page, pulsante);
});
