// Aiuti dei test del ritaglio nell'editor (tavola cp/ritaglio.html): aprirlo,
// il suo pannello, la riga dei bordi e le misure scritte sulla pagina.
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

const image = (file: string, name: string) => ({
  name,
  mimeType: "image/jpeg",
  buffer: readFileSync(new URL(`../crop/${file}`, import.meta.url)),
});
/** 230 × 315 mm, un foglio chiaro di 208 × 295 mm ruotato di 2,2° su sfondo scuro: i bordi si trovano */
export const crookedSheet = (name = "foglio.jpg") => image("foglio-storto.jpg", name);
/** 200 × 260 mm, un foglio bianco su bianco: i bordi non si trovano */
export const whiteOnWhite = () => image("bianco-su-bianco.jpg", "bianco.jpg");

/** Il pulsante Ritaglia, nella barra sopra l'anteprima */
export const cropButton = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" }).getByRole("button", { name: "Ritaglia" });
/** Il ritaglio è aperto: il suo titolo nella barra del titolo */
export const cropHeading = (page: Page) => page.getByRole("heading", { name: /^Ritaglia la pagina \d+$/ });
/** Il pannello dei comandi, a destra */
export const cropPanel = (page: Page) => page.getByRole("complementary", { name: "Ritaglio" });
/** La riga in cima al palco che dice com'è andata la ricerca dei bordi */
export const EDGES = /^Bordi (non )?trovati/;
/** Le misure scritte in fondo alla pagina, che aprono i campi per cambiarle */
export const cropSizeTag = (page: Page) => page.getByRole("button", { name: /^\d+ × \d+ mm/ });

/** Le misure del ritaglio, in millimetri */
export async function cropSize(page: Page): Promise<{ width: number; height: number }> {
  const text = (await cropSizeTag(page).textContent()) ?? "";
  const m = /^(\d+) × (\d+) mm/.exec(text);
  expect(m, `misure non leggibili: "${text}"`).not.toBeNull();
  return { width: Number(m![1]), height: Number(m![2]) };
}

/** Apre il ritaglio sulla pagina mostrata e aspetta la ricerca dei bordi */
export async function openCrop(page: Page) {
  await expect(cropButton(page)).toBeEnabled();
  await cropButton(page).click();
  await expect(cropHeading(page)).toBeVisible();
  await expect(page.getByText(EDGES)).toBeVisible({ timeout: 10_000 });
}

/** Dove si può fermare il ritaglio: la ricerca dei bordi, il JPEG che si prepara, la pagina ritagliata che si riapre */
export type CropStop = "bordi" | "jpeg" | "riapertura";
type WithStops = Window & { __fermate: { attiva: CropStop | null; code: (() => void)[] } };

/** Prepara le fermate del ritaglio: si chiama prima di aprire l'app */
export async function installCropStops(page: Page) {
  await page.addInitScript(() => {
    const stops: WithStops["__fermate"] = { attiva: null, code: [] };
    (window as unknown as WithStops).__fermate = stops;
    const pass = (stop: CropStop) =>
      stops.attiva === stop ? new Promise<void>((resolve) => void stops.code.push(resolve)) : null;

    window.Worker = new Proxy(window.Worker, {
      construct(Real, args: [string | URL, WorkerOptions?]) {
        const worker = new Real(...args);
        if (String(args[0]).includes("edges.worker")) {
          const send = worker.postMessage.bind(worker) as (...message: unknown[]) => void;
          worker.postMessage = (...message: unknown[]) => {
            const held = pass("bordi");
            if (held) void held.then(() => send(...message));
            else send(...message);
          };
        }
        return worker;
      },
    });

    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      const held = pass("jpeg");
      if (held) void held.then(() => toBlob.apply(this, args));
      else toBlob.apply(this, args);
    };
    const convert = OffscreenCanvas.prototype.convertToBlob;
    OffscreenCanvas.prototype.convertToBlob = async function (options) {
      await pass("jpeg");
      return convert.call(this, options);
    };

    const decode = window.createImageBitmap.bind(window) as (...args: unknown[]) => Promise<ImageBitmap>;
    window.createImageBitmap = (async (...args: unknown[]) => {
      if (args[0] instanceof File && args[0].name.endsWith("ritagliata.jpg")) await pass("riapertura");
      return decode(...args);
    }) as typeof createImageBitmap;
  });
}

/** Da adesso il ritaglio si ferma lì (null: niente si ferma più, quello che è fermo resta fermo) */
export const stopCropAt = (page: Page, stop: CropStop | null) =>
  page.evaluate((s) => {
    (window as unknown as WithStops).__fermate.attiva = s;
  }, stop);
/** Aspetta che il ritaglio sia arrivato alla fermata */
export const waitCropStopped = (page: Page) =>
  expect.poll(() => page.evaluate(() => (window as unknown as WithStops).__fermate.code.length)).toBeGreaterThan(0);
/** Lascia andare quello che si era fermato */
export const releaseCrop = (page: Page) =>
  page.evaluate(() => {
    const stops = (window as unknown as WithStops).__fermate;
    stops.attiva = null;
    for (const go of stops.code.splice(0)) go();
  });
