// La leggibilità della Fotocopia (T29/AC5 e T29/AC6), in chiaro e in scuro,
// negli stati che il catalogo (docs/design/catalogo/fotocopia.md) assegna a
// T29 con `Task scuro:`: «Dal vetro» (2 copie, bianco e nero), «Dall'alimentatore
// vuoto», «Copia in corso» (copia 1 di 2) e «Copia finita».
//
// - AC5: ogni testo visibile del foglio, fuori dai fogli disegnati e dalle
//   foto (`data-foglio`), arriva a 4,5:1 sul fondo che si vede (3:1 il testo
//   grande): `leggibilita` di e2e/contrasto.ts.
// - AC6: ogni controllo del foglio sopra, premuto e a fuoco da tastiera, con
//   le voci scelte scelte (Dal vetro o Dall'alimentatore, Bianco e nero), resta
//   sopra le stesse soglie e cambia uno sfondo o un bordo, non solo il colore
//   del testo: `statiDeiControlli` di e2e/contrasto.ts.
//
// Lo stato «premuto» lascia il tasto sopra il controllo, che riceve un clic:
// come in leggibilita/tronco.spec.ts, finché `__senzaClic` è acceso un
// ascoltatore in cattura sul document lo ferma prima dell'app, così il foglio
// resta com'è (niente copia avviata, foglio chiuso o stato cambiato).
import type { Locator, Page } from "@playwright/test";
import { leggibilita, statiDeiControlli } from "../contrasto";
import { copyTile, expect, holdJobs, openApp, test, zoneWord, type ScenarioName } from "../fixtures";
import { copySheet, copySource, holdWhenScanned, makeCopies, moreCopies } from "../aiuti/fotocopia";

type Tema = "light" | "dark";
const TEMI: Tema[] = ["light", "dark"];
const NOME: Record<Tema, string> = { light: "in chiaro", dark: "in scuro" };

type Stato = "dal vetro" | "alimentatore vuoto" | "copia in corso" | "copia finita";
const STATI: Stato[] = ["dal vetro", "alimentatore vuoto", "copia in corso", "copia finita"];
const SCENARIO: Record<Stato, ScenarioName> = {
  "dal vetro": "pronta",
  "alimentatore vuoto": "alimentatore-vuoto",
  "copia in corso": "pronta",
  "copia finita": "pronta",
};

type ConFreno = Window & { __senzaClic?: boolean };

const senzaClic = (page: Page, acceso: boolean) =>
  page.evaluate((on) => {
    (window as ConFreno).__senzaClic = on;
  }, acceso);

/**
 * Apre l'app nel tema, apre il foglio Fotocopia e lo porta nello stato del
 * catalogo, poi spegne transizioni e animazioni e mette il freno ai clic.
 * Restituisce il foglio.
 */
async function apri(page: Page, tema: Tema, stato: Stato): Promise<Locator> {
  await page.emulateMedia({ colorScheme: tema });
  await openApp(page, { scenario: SCENARIO[stato] });
  await expect(zoneWord(page)).toHaveText("Pronta", { timeout: 10_000 });
  await copyTile(page).click();
  const foglio = copySheet(page);
  await expect(foglio).toBeVisible();

  if (stato === "alimentatore vuoto") {
    await copySource(page, "Dall'alimentatore").click();
    await expect(copySource(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "true");
    await expect(foglio.getByText("L'alimentatore è vuoto: metti i fogli a faccia in su.", { exact: true })).toBeVisible({
      timeout: 10_000,
    });
  } else {
    await moreCopies(page).click();
    await expect(makeCopies(page)).toHaveText("Fai 2 copie");
    await expect(copySource(page, "Dal vetro")).toHaveAttribute("aria-pressed", "true");
    if (stato !== "dal vetro") {
      await holdWhenScanned(page);
      await makeCopies(page).click();
      await expect(foglio.getByText("Copia 1 di 2", { exact: true })).toBeVisible({ timeout: 15_000 });
      if (stato === "copia finita") {
        await holdJobs(page, false);
        await expect(foglio.getByText("Sono uscite 2 copie", { exact: true })).toBeVisible({ timeout: 20_000 });
      }
    }
  }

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
  await page.evaluate(() => document.fonts.ready);
  return foglio;
}

/** Lascia andare la stampa trattenuta, prima di riaprire l'app */
async function chiudi(page: Page, stato: Stato) {
  if (stato === "copia in corso") await holdJobs(page, false);
}

test("leggibilità fotocopia: chiaro e scuro", async ({ page }) => {
  test.setTimeout(240_000);
  const problemi: string[] = [];

  for (const tema of TEMI) {
    for (const stato of STATI) {
      const foglio = await apri(page, tema, stato);
      const chi = `fotocopia ${stato} ${NOME[tema]}`;
      for (const t of await leggibilita(page, foglio)) {
        problemi.push(`${chi}: «${t.testo}» ${t.colore} su ${t.fondo} = ${t.rapporto.toFixed(2)}:1 (serve ${t.soglia}:1)`);
      }
      await chiudi(page, stato);
    }
  }

  expect(problemi, "testi leggibili nel foglio Fotocopia, in chiaro e in scuro").toEqual([]);
});

test("leggibilità fotocopia: stati dei controlli", async ({ page }) => {
  test.setTimeout(300_000);
  const problemi: string[] = [];

  for (const tema of TEMI) {
    for (const stato of STATI) {
      const foglio = await apri(page, tema, stato);
      const chi = `fotocopia ${stato} ${NOME[tema]}`;
      await senzaClic(page, true);
      try {
        for (const p of await statiDeiControlli(page, foglio)) {
          problemi.push(`${chi}: ${p.controllo} ${p.stato}, ${p.motivo} (${p.dettaglio})`);
        }
      } finally {
        await senzaClic(page, false);
      }
      await expect(foglio, `${chi}: ancora lì dopo gli stati`).toBeVisible();
      await chiudi(page, stato);
    }
  }

  expect(problemi, "stati dei controlli leggibili e visibili nel foglio Fotocopia, in chiaro e in scuro").toEqual([]);
});
