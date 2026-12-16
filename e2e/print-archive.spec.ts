// Ogni stampa riuscita finisce nell'archivio (T3). Alla fine di una stampa
// riuscita di un solo PDF o JPEG l'app chiama archive_print una volta, con la
// busta binaria di archive/prints.rs: 4 byte con la lunghezza
// dell'intestazione (u32 little endian), l'intestazione JSON
// `{ name, fileName, settings, fileBytes, thumbnailBytes }`, i byte del file e
// quelli della miniatura JPEG.
//
// Le buste si leggono avvolgendo `__TAURI_INTERNALS__.invoke` dopo l'avvio
// (il finto backend è già installato): la prova vede ogni chiamata ad
// archive_print, anche quelle che fa fallire lei (AC6).
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import {
  docCards,
  editorTitle,
  expect,
  goTo,
  holdJobs,
  makePdf,
  makePng,
  openMoreOptions,
  openPrint,
  optionSwitch,
  printButton,
  setScenario,
  test,
} from "./fixtures";

type OpenOptions = Parameters<typeof openPrint>[1];

/** L'errore che archive_print restituisce in AC6 */
interface SpyError {
  kind: string;
  message: string;
}

/** Il lato pagina della spia: i corpi di archive_print, copiati, nell'ordine */
interface ArchiveSpy {
  __archivePrints: (Uint8Array<ArrayBuffer> | null)[];
}

interface TauriInvoke {
  __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown, options?: unknown) => Promise<unknown> };
}

/** Una busta di archive_print letta nella pagina */
interface Envelope {
  /** La lunghezza del corpo e quella attesa dalle lunghezze dichiarate */
  total: number;
  expected: number;
  header: { name: unknown; fileName: unknown; settings: unknown; fileBytes: unknown; thumbnailBytes: unknown };
  file: number[];
  thumbnail: { jpeg: boolean; width: number; height: number };
}

/**
 * Avvolge l'invoke del finto backend: ogni archive_print lascia una copia
 * del corpo. Con `fail` la chiamata fallisce con quell'errore.
 */
async function spyArchive(page: Page, fail: SpyError | null = null) {
  await page.evaluate((fail) => {
    const w = window as unknown as ArchiveSpy & TauriInvoke;
    const original = w.__TAURI_INTERNALS__.invoke;
    w.__archivePrints = [];
    w.__TAURI_INTERNALS__.invoke = async (cmd, args, options) => {
      if (cmd === "archive_print") {
        let bytes: Uint8Array<ArrayBuffer> | null = null;
        if (args instanceof ArrayBuffer) bytes = new Uint8Array(args.slice(0));
        else if (ArrayBuffer.isView(args)) {
          bytes = new Uint8Array(args.byteLength);
          bytes.set(new Uint8Array(args.buffer, args.byteOffset, args.byteLength));
        }
        w.__archivePrints.push(bytes);
        if (fail) throw fail;
      }
      return original(cmd, args, options);
    };
  }, fail);
}

/** openPrint con la spia di archive_print già pronta */
async function openSpiedPrint(page: Page, opts: OpenOptions = {}, fail: SpyError | null = null) {
  await openPrint(page, opts);
  await spyArchive(page, fail);
}

/** Quante volte l'app ha chiamato archive_print */
const archiveCalls = (page: Page) => page.evaluate(() => (window as unknown as ArchiveSpy).__archivePrints.length);

/** Le buste ricevute, lette come archive/prints.rs */
const envelopes = (page: Page): Promise<(Envelope | null)[]> =>
  page.evaluate(async () => {
    const out: (Envelope | null)[] = [];
    for (const bytes of (window as unknown as ArchiveSpy).__archivePrints) {
      if (!bytes) {
        out.push(null);
        continue;
      }
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const headerLength = view.getUint32(0, true);
      const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLength))) as Envelope["header"];
      const fileStart = 4 + headerLength;
      const fileEnd = fileStart + Number(header.fileBytes);
      const thumbEnd = fileEnd + Number(header.thumbnailBytes);
      const thumb = bytes.subarray(fileEnd, thumbEnd);
      const jpeg = thumb[0] === 0xff && thumb[1] === 0xd8;
      let width = 0;
      let height = 0;
      try {
        const bitmap = await createImageBitmap(new Blob([thumb], { type: "image/jpeg" }));
        ({ width, height } = bitmap);
        bitmap.close();
      } catch {
        // Non è un'immagine: restano 0 × 0
      }
      out.push({
        total: bytes.length,
        expected: thumbEnd,
        header,
        file: Array.from(bytes.subarray(fileStart, fileEnd)),
        thumbnail: { jpeg, width, height },
      });
    }
    return out;
  });

/** Aspetta la prima chiamata ad archive_print, poi controlla che resti l'unica */
async function expectArchivedOnce(page: Page) {
  await expect.poll(() => archiveCalls(page), { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(1_000);
  expect(await archiveCalls(page), "archive_print chiamato più di una volta").toBe(1);
}

/** Un esito che non si archivia: archive_print non arriva nemmeno dopo un po' */
async function expectNotArchived(page: Page) {
  await page.waitForTimeout(1_500);
  expect(await archiveCalls(page), "archive_print chiamato per una stampa da non archiviare").toBe(0);
}

const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
const resultButton = (page: Page, name: string) => page.getByRole("main").getByRole("button", { name, exact: true });

/** Il JPEG vero del finto backend, come foto da stampare */
const JPEG = readFileSync(new URL("../src/e2e/scan-preview.jpg", import.meta.url));

/** Le chiavi del record della stampa (toPrintRecord) */
const RECORD_KEYS = ["duplex", "fit", "order", "pages", "settings", "turns", "version"];

const NOT_SAVED = "Stampa riuscita, ma non salvata in Documenti.";
const NOT_ARCHIVABLE = "Si salvano in Documenti solo le stampe di un PDF o di un JPEG.";

// T3/AC3
test.describe("stampa-archiviata", () => {
  test("stampa-archiviata: un PDF in 2 copie finisce in archivio una volta, con file, impostazioni e miniatura, ed è in cima a Documenti", async ({
    page,
  }) => {
    const pdf = makePdf(3);
    await openSpiedPrint(page, { scenario: "archivio", file: { name: "relazione.pdf", mimeType: "application/pdf", buffer: pdf } });
    await page.getByRole("button", { name: "Una copia in più" }).click();
    await expect(printButton(page)).toHaveText("Stampa 3 pagine × 2");
    await printButton(page).click();
    await finished(page);
    await expect(page.getByText("Sono usciti tutti i 6 fogli.")).toBeVisible();
    await expectArchivedOnce(page);

    const [sent] = await envelopes(page);
    expect(sent, "il corpo di archive_print è binario").not.toBeNull();
    const { total, expected, header, file, thumbnail } = sent!;
    expect(total, "busta: intestazione, file e miniatura, senza byte in più o in meno").toBe(expected);
    expect(header.name).toBe("relazione");
    expect(header.fileName).toBe("relazione.pdf");
    expect(Buffer.from(file).equals(pdf), "i byte del file sono quelli scelti").toBe(true);

    const record = header.settings as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(RECORD_KEYS);
    expect(record).toMatchObject({ version: 1, pages: 3, order: [1, 2, 3], fit: "fit", turns: {} });
    expect(record.settings).toMatchObject({
      media: "iso_a4_210x297mm",
      mediaType: "stationery",
      quality: "normal",
      color: true,
      copies: 2,
      borderless: false,
      duplex: false,
    });

    expect(thumbnail.jpeg, "la miniatura è un JPEG").toBe(true);
    expect(thumbnail.width).toBeGreaterThan(0);
    expect(Math.max(thumbnail.width, thumbnail.height)).toBeLessThanOrEqual(400);
    // La prima pagina A4 è verticale
    expect(thumbnail.height).toBeGreaterThan(thumbnail.width);

    // Nessuna riga sull'archivio: è andata bene
    await expect(page.getByText(NOT_SAVED)).toHaveCount(0);
    await expect(page.getByText(NOT_ARCHIVABLE)).toHaveCount(0);

    // In cima a Documenti, sopra le scansioni di prima
    await goTo(page, "Documenti");
    await expect(docCards(page)).toHaveCount(4);
    await expect(docCards(page).first()).toContainText("relazione");
  });

  test("stampa-archiviata: un JPEG si archivia con i suoi byte e il suo nome", async ({ page }) => {
    await openSpiedPrint(page, { file: { name: "foto.jpg", mimeType: "image/jpeg", buffer: JPEG } });
    await printButton(page).click();
    await finished(page);
    await expectArchivedOnce(page);

    const [sent] = await envelopes(page);
    expect(sent).not.toBeNull();
    expect(sent!.total).toBe(sent!.expected);
    expect(sent!.header.name).toBe("foto");
    expect(sent!.header.fileName).toBe("foto.jpg");
    expect(Buffer.from(sent!.file).equals(JPEG), "i byte del file sono quelli scelti").toBe(true);
    expect(sent!.header.settings).toMatchObject({ version: 1, pages: 1, order: [1] });
    expect(sent!.thumbnail.jpeg).toBe(true);
    expect(sent!.thumbnail.width).toBeGreaterThan(0);
    expect(Math.max(sent!.thumbnail.width, sent!.thumbnail.height)).toBeLessThanOrEqual(400);
  });
});

// T3/AC4
test("stampa-ripresa-archiviata-una-volta: ferma alla pagina 2, ripresa e finita, archive_print una volta sola", async ({ page }) => {
  await openSpiedPrint(page);
  await page.evaluate(() => window.__e2e.faults.push({ send: 2, error: { kind: "rejected", message: "documento non valido" } }));
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 15_000 });
  await expectNotArchived(page);

  await resultButton(page, "Riprendi da pagina 2").click();
  await finished(page);
  await expectArchivedOnce(page);
  const [sent] = await envelopes(page);
  // Il record è quello della stampa intera, non del pezzo ripreso
  expect(sent?.header.settings).toMatchObject({ version: 1, pages: 3, order: [1, 2, 3] });
});

// T3/AC5. Ogni caso finisce con una stampa riuscita: la prova che, dove
// non si archivia, è una scelta e non l'archivio che manca.
test.describe("stampa-non-archiviata", () => {
  test("stampa-non-archiviata: una stampa annullata non si archivia", async ({ page }) => {
    await openSpiedPrint(page);
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(page.getByText(/^0 di 3 fogli stampati · pagina 1/)).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Annulla stampa" }).click();
    await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible();
    await expectNotArchived(page);

    await holdJobs(page, false);
    await resultButton(page, "Torna alle opzioni").click();
    await printButton(page).click();
    await finished(page);
    await expectArchivedOnce(page);
  });

  test("stampa-non-archiviata: una stampa finita con un errore non si archivia", async ({ page }) => {
    await openSpiedPrint(page, { scenario: "stampa-rifiutata" });
    await printButton(page).click();
    await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 10_000 });
    await expectNotArchived(page);

    await setScenario(page, "pronta");
    await resultButton(page, "Torna alle opzioni").click();
    await printButton(page).click();
    await finished(page);
    await expectArchivedOnce(page);
  });

  test("stampa-non-archiviata: il foglio di prova del fronte e retro non si archivia", async ({ page }) => {
    await openSpiedPrint(page);
    await openMoreOptions(page);
    await optionSwitch(page, "Fronte e retro").click();
    await expect(optionSwitch(page, "Fronte e retro")).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Stampa il foglio di prova" }).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await expect(page.getByRole("heading", { name: "Foglio di prova", exact: true })).toBeVisible({ timeout: 15_000 });
    await expectNotArchived(page);

    await page.getByRole("group", { name: "Dietro all'1 c'è il numero…" }).getByRole("button", { name: "4" }).click();
    await page
      .getByRole("group", { name: "La sua freccia punta in alto, come quella dell'1?" })
      .getByRole("button", { name: "No, è capovolto" })
      .click();
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await printButton(page).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await finished(page);
    await expectArchivedOnce(page);
  });
});

// T3/AC6
test("stampa-archivio-errore: archive_print fallisce, la stampa resta riuscita e il risultato lo dice", async ({ page }) => {
  await openSpiedPrint(page, {}, { kind: "archive", message: "disco pieno" });
  await printButton(page).click();
  await finished(page);
  await expectArchivedOnce(page);

  await expect(page.getByRole("main").getByText(NOT_SAVED)).toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible();
  await expect(page.getByText("Sono usciti tutti i 3 fogli.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toHaveCount(0);
  await expect(page.getByText(NOT_ARCHIVABLE)).toHaveCount(0);
});

// T3/AC7
test.describe("stampa-non-archiviabile", () => {
  test("stampa-non-archiviabile: due file stampati insieme non si archiviano, e il risultato lo dice", async ({ page }) => {
    await openSpiedPrint(page);
    await page
      .locator('input[type="file"][aria-label="Aggiungi un file"]')
      .setInputFiles({ name: "allegato.pdf", mimeType: "application/pdf", buffer: makePdf(1) });
    await expect(editorTitle(page, "relazione.pdf e un altro")).toBeVisible();
    await expect(printButton(page)).toHaveText("Stampa 4 pagine");
    await printButton(page).click();
    await finished(page);

    await expect(page.getByRole("main").getByText(NOT_ARCHIVABLE)).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText(NOT_SAVED)).toHaveCount(0);
    await expectNotArchived(page);
  });

  test("stampa-non-archiviabile: un PNG non si archivia, e il risultato lo dice", async ({ page }) => {
    await openSpiedPrint(page, { file: { name: "mare.png", mimeType: "image/png", buffer: makePng(1200, 800) } });
    await printButton(page).click();
    await finished(page);

    await expect(page.getByRole("main").getByText(NOT_ARCHIVABLE)).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText(NOT_SAVED)).toHaveCount(0);
    await expectNotArchived(page);
  });
});
