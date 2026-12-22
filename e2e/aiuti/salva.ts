// Aiuti dei test di Salva e Condividi (T14 e T37): il pannello e le sue
// schede, e come si arriva agli stati delle tavole cp/editor-salva e
// cp/editor-condividi.
import { expect, type Page } from "@playwright/test";
import { docCard, docPanel, editorTitle, openPrint, openSection, printButton } from "../fixtures";
import { cropButton, openCrop } from "./ritaglio";

/** La scansione della tavola cp/editor-salva: ARCHIVE_24, scenario "documenti" */
export const SCANSIONE = "Scansione 2026-12-15 09.40";

/** La colonna a destra dell'editor */
export const pannello = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
export type SchedaFuori = "Salva" | "Condividi";
/** Il contenuto di una scheda, etichettato dalla scheda */
export const scheda = (page: Page, nome: SchedaFuori) => pannello(page).getByRole("tabpanel", { name: nome, exact: true });

/** Sceglie Salva o Condividi e aspetta il suo contenuto */
export async function apriScheda(page: Page, nome: SchedaFuori) {
  await pannello(page).getByRole("tab", { name: nome, exact: true }).click();
  await expect(scheda(page, nome)).toBeVisible();
}

/** Ritaglia la pagina mostrata con il rettangolo proposto (i bordi trovati, o tutta la pagina) */
export async function ritagliaPagina(page: Page) {
  await openCrop(page);
  await page.getByRole("button", { name: "Applica", exact: true }).click();
  await expect(cropButton(page)).toBeVisible({ timeout: 10_000 });
}

/** La scansione delle 9.40 aperta da Documenti nell'editor, senza ritagli */
export async function apriScansione(page: Page) {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await docCard(page, SCANSIONE).click();
  await docPanel(page).getByRole("button", { name: "Apri", exact: true }).click();
  await expect(editorTitle(page, SCANSIONE)).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 3 pagine", { timeout: 10_000 });
}

/** Lo stato di cp/editor-salva: la scansione con la pagina 1 ritagliata, sulla scheda Salva */
export async function apriSalva(page: Page) {
  await apriScansione(page);
  await ritagliaPagina(page);
  await apriScheda(page, "Salva");
  await expect(scheda(page, "Salva").getByRole("group", { name: "Con il ritaglio", exact: true })).toBeVisible();
}

/** Lo stato di cp/editor-condividi: relazione.pdf di 3 pagine dal Mac, sulla scheda Condividi */
export async function apriCondividi(page: Page) {
  await openPrint(page);
  await expect(printButton(page)).toHaveText("Stampa 3 pagine", { timeout: 10_000 });
  await apriScheda(page, "Condividi");
}

// ——— Le pagine che escono, per contenuto ———

/** Una pagina uscita: le misure e i grigi in una griglia quadrata, che si può girare */
export interface Uscita {
  width: number;
  height: number;
  griglia: number[];
}
const LATO = 32;
const BUSTE = ["save_pages", "replace_pages", "export_document", "share_document"];
type ConBuste = Window & { __buste?: ArrayBuffer[]; __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown, opts?: unknown) => Promise<unknown> } };

/** Da qui tiene le buste che l'app manda al backend: il finto backend ne conserva solo le misure */
export const tieniBuste = (page: Page) =>
  page.evaluate((comandi) => {
    const w = window as unknown as ConBuste;
    const invoke = w.__TAURI_INTERNALS__.invoke;
    w.__buste = [];
    w.__TAURI_INTERNALS__.invoke = (cmd, args, opts) => {
      if (comandi.includes(cmd) && args instanceof ArrayBuffer) w.__buste!.push(args.slice(0));
      return invoke(cmd, args, opts);
    };
  }, BUSTE);

/** Le pagine JPEG della busta numero `n` (da 1), aspettandola */
export async function pagineUscite(page: Page, n: number): Promise<Uscita[]> {
  await expect.poll(() => page.evaluate(() => (window as unknown as ConBuste).__buste!.length), { timeout: 30_000 }).toBe(n);
  return page.evaluate(
    async ([at, lato]) => {
      const body = (window as unknown as ConBuste).__buste![at];
      const testa = new DataView(body).getUint32(0, true);
      const { pages } = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, testa))) as { pages: number[] };
      const out = [];
      let da = 4 + testa;
      for (const lunghezza of pages) {
        const img = await createImageBitmap(new Blob([body.slice(da, da + lunghezza)], { type: "image/jpeg" }));
        da += lunghezza;
        const c = document.createElement("canvas");
        c.width = c.height = lato;
        const ctx = c.getContext("2d")!;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, lato, lato);
        const px = ctx.getImageData(0, 0, lato, lato).data;
        out.push({ width: img.width, height: img.height, griglia: Array.from({ length: lato * lato }, (_, i) => px[i * 4]) });
      }
      return out;
    },
    [n - 1, LATO] as const,
  );
}

/** Di quanti quarti in senso orario `ora` è girata rispetto a `prima`: quello che le somiglia di più */
export function quarti(prima: Uscita, ora: Uscita): number {
  let g = prima.griglia;
  const lontana: number[] = [];
  for (let k = 0; k < 4; k++) {
    lontana.push(g.reduce((somma, v, i) => somma + Math.abs(v - ora.griglia[i]), 0));
    const da = g;
    g = da.map((_, i) => da[(LATO - 1 - (i % LATO)) * LATO + Math.floor(i / LATO)]);
  }
  const vicine = [...lontana].sort((a, b) => a - b);
  expect(vicine[1], `il verso si riconosce: ${lontana.join(", ")}`).toBeGreaterThan(vicine[0] * 1.2 + 1);
  return lontana.indexOf(vicine[0]);
}

/**
 * Un PNG con un riquadro azzurro e un rettangolo nero in alto a sinistra: il
 * verso si riconosce anche dopo un ritaglio. Serve una pagina già aperta
 */
export async function fotoSegnata(page: Page, name: string, width: number, height: number) {
  const dati = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      const riquadro = (colore: string, x: number, y: number, largo: number, alto: number) => {
        ctx.fillStyle = colore;
        ctx.fillRect(x * w, y * h, largo * w, alto * h);
      };
      riquadro("white", 0, 0, 1, 1);
      riquadro("#d9e6ff", 0.08, 0.08, 0.84, 0.84);
      riquadro("black", 0.14, 0.14, 0.3, 0.3);
      return c.toDataURL("image/png").split(",")[1];
    },
    [width, height] as const,
  );
  return { name, mimeType: "image/png", buffer: Buffer.from(dati, "base64") };
}

/** Mostra la pagina `n` e la gira di `volte` quarti dalla barra dell'anteprima */
export async function giraPagina(page: Page, n: number, verso: "destra" | "sinistra", volte = 1) {
  await page.getByRole("region", { name: "Pagine" }).getByRole("button", { name: `Mostra la pagina ${n}`, exact: true }).click();
  for (let k = 0; k < volte; k++) await page.getByRole("button", { name: `Ruota a ${verso}`, exact: true }).click();
}

/** Dove sta il segno nero di `fotoSegnata`: 0 in alto a sinistra, 1 in alto a destra, 2 in basso a destra, 3 in basso a sinistra */
export function angolo(griglia: readonly number[]): number {
  const somme = [0, 0, 0, 0];
  griglia.forEach((v, i) => {
    const destra = i % LATO >= LATO / 2;
    const sotto = Math.floor(i / LATO) >= LATO / 2;
    somme[sotto ? (destra ? 2 : 3) : destra ? 1 : 0] += v;
  });
  return somme.indexOf(Math.min(...somme));
}

/** Lo stesso, nella pagina che l'anteprima mostra sul foglio */
export const angoloInAnteprima = async (page: Page) =>
  angolo(
    await page
      .getByRole("main")
      .getByRole("img", { name: /^La pagina \d+ sul foglio/ })
      .evaluate(async (img: HTMLImageElement, lato) => {
        await img.decode();
        const c = document.createElement("canvas");
        c.width = c.height = lato;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0, lato, lato);
        const px = ctx.getImageData(0, 0, lato, lato).data;
        return Array.from({ length: lato * lato }, (_, i) => px[i * 4]);
      }, LATO),
  );

/** Il PDF di makePdf con le pagine `stese` orizzontali (la misura cambia, i byte no) */
export function conPagineStese(pdf: Buffer, stese: readonly number[]): Buffer {
  let n = 0;
  const testo = pdf.toString("latin1").replace(/\[0 0 595 842\]/g, (box) => (stese.includes(++n) ? "[0 0 842 595]" : box));
  return Buffer.from(testo, "latin1");
}

/** Una carta più larga che alta, che la finta stampante di partenza non ha */
export const CARTA_STESA = { keyword: "om_stesa_297x210mm", widthHmm: 29700, heightHmm: 21000 };

/** Prima di aprire l'app: la stampante dichiara anche CARTA_STESA */
export const conCartaStesa = (page: Page) =>
  page.addInitScript((carta) => {
    type Invoke = (cmd: string, ...resto: unknown[]) => Promise<unknown>;
    const conCarta =
      (vero: Invoke): Invoke =>
      async (cmd, ...resto) => {
        const risposta = await vero(cmd, ...resto);
        if (cmd !== "printer_capabilities") return risposta;
        const caps = risposta as { media: { keyword: string }[] };
        return { ...caps, media: [...caps.media.filter((m) => m.keyword !== carta.keyword), carta] };
      };
    // La finta IPC mette il suo invoke qui (e poi lo avvolge): ognuno passa da conCarta
    let invoke: Invoke;
    const interno = {};
    Object.defineProperty(interno, "invoke", { configurable: true, enumerable: true, get: () => invoke, set: (f: Invoke) => (invoke = conCarta(f)) });
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = interno;
  }, CARTA_STESA);
