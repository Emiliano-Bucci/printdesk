// La leggibilità del tronco (T36/AC5), in chiaro e in scuro: la barra
// laterale, la barra del titolo con la pillola e il suo riquadro aperto, e le
// tre fasce (rossa, ambra, mirtillo). Ogni testo arriva a 4,5:1 sul fondo che
// si vede (3:1 il testo grande), e ogni voce e controllo sopra, premuto e a
// fuoco da tastiera resta sopra le stesse soglie e cambia uno sfondo o un
// bordo, non solo il colore del testo.
//
// Gli aiuti sono quelli di e2e/contrasto.ts:
// - `leggibilita(page, radice)`: i testi visibili sotto soglia;
// - `statiDeiControlli(page, radice)`: i problemi degli stati sopra, premuto e
//   a fuoco, con `motivo` "contrasto" o "solo-testo".
//
// La barra del titolo (`data-titlebar` in Shell.tsx) non ha testi suoi: il suo
// testo è la pillola, che le sta sopra al centro, e si controlla come radice.
import type { Locator, Page } from "@playwright/test";
import { leggibilita, statiDeiControlli } from "../contrasto";
import { expect, openApp, pill, pillPanel, pillWord, sections, sidebar, test, type ScenarioName } from "../fixtures";

type Tema = "light" | "dark";
const TEMI: Tema[] = ["light", "dark"];
const NOME: Record<Tema, string> = { light: "in chiaro", dark: "in scuro" };

/** La barra laterale: l'<aside> con la navigazione "Sezioni" */
const barraLaterale = (page: Page) => sidebar(page).filter({ has: sections(page) });

interface Fascia {
  tono: "rosso" | "ambra" | "blu";
  scenario: ScenarioName;
  savedStatus?: ScenarioName;
}

/** Una fascia per colore, negli scenari di fascia.spec.ts */
const FASCE: Fascia[] = [
  { tono: "rosso", scenario: "non-risponde", savedStatus: "pronta" },
  { tono: "ambra", scenario: "inchiostro-basso" },
  { tono: "blu", scenario: "nuovo-indirizzo", savedStatus: "pronta" },
];

type ConFreno = Window & { __senzaClic?: boolean };

/**
 * Apre l'app nel tema e nello scenario, senza transizioni (gli stati si
 * leggono subito). Lo stato «premuto» di `statiDeiControlli` lascia il tasto
 * sopra il controllo, che quindi riceve un clic: finché `__senzaClic` è
 * acceso, un ascoltatore in cattura sul document lo ferma prima dell'app, così
 * la fascia, la pillola e il riquadro restano come sono (niente «No, lascia
 * stare», niente riquadro che si chiude, niente cambio di pagina).
 */
async function apri(page: Page, tema: Tema, scenario: ScenarioName, savedStatus?: ScenarioName) {
  await page.emulateMedia({ colorScheme: tema });
  await openApp(page, { scenario, ...(savedStatus && { savedStatus }) });
  await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });
  await page.evaluate(() => {
    document.addEventListener(
      "click",
      (e) => {
        if (!(window as ConFreno).__senzaClic) return;
        e.stopImmediatePropagation();
        e.preventDefault();
      },
      true,
    );
  });
}

const senzaClic = (page: Page, acceso: boolean) =>
  page.evaluate((on) => {
    (window as ConFreno).__senzaClic = on;
  }, acceso);

test("leggibilità tronco: chiaro, scuro e stati", async ({ page }) => {
  test.setTimeout(240_000);
  const problemi: string[] = [];

  /** Testi a riposo e stati dei controlli sotto `radice` */
  const controlla = async (chi: string, radice: Locator) => {
    await expect(radice, `${chi}: visibile`).toBeVisible({ timeout: 10_000 });
    for (const t of await leggibilita(page, radice)) {
      problemi.push(`${chi}: «${t.testo}» ${t.colore} su ${t.fondo} = ${t.rapporto.toFixed(2)}:1 (serve ${t.soglia}:1)`);
    }
    await senzaClic(page, true);
    try {
      for (const p of await statiDeiControlli(page, radice)) {
        problemi.push(`${chi}: ${p.controllo} ${p.stato}, ${p.motivo} (${p.dettaglio})`);
      }
    } finally {
      await senzaClic(page, false);
    }
    await expect(radice, `${chi}: ancora lì dopo gli stati`).toBeVisible();
  };

  for (const tema of TEMI) {
    for (const f of FASCE) {
      await apri(page, tema, f.scenario, f.savedStatus);
      const fascia = page.locator(`[data-band][data-tone="${f.tono}"]`).first();
      await controlla(`fascia ${f.tono} ${NOME[tema]}`, fascia);
    }

    // Barra laterale, pillola e riquadro, con la stampante pronta
    await apri(page, tema, "pronta");
    await expect(pillWord(page)).toHaveText("Pronta", { timeout: 10_000 });
    await controlla(`barra laterale ${NOME[tema]}`, barraLaterale(page));
    await controlla(`pillola ${NOME[tema]}`, pill(page));
    await pill(page).click();
    await expect(pillPanel(page)).toBeVisible();
    await controlla(`riquadro della pillola ${NOME[tema]}`, pillPanel(page));
  }

  expect(problemi, "testi leggibili e stati visibili nel tronco, in chiaro e in scuro").toEqual([]);
});
