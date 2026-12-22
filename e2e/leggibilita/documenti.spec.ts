// La leggibilità di Documenti (T33/AC8 e T33/AC9), in chiaro e in scuro,
// negli stati che il catalogo (docs/design/catalogo/documenti.md) assegna a
// T33 con `Task scuro:`: una stampa scelta, una scansione scelta, la rinomina
// con un nome già usato, la domanda sul Cestino, l'avviso con Annulla,
// l'archivio vuoto e la ricerca di `fattura` senza risultati.
//
// Gli aiuti sono quelli di e2e/contrasto.ts:
// - `leggibilita(page, radice)`: i testi visibili sotto soglia (4,5:1, 3:1 il
//   testo grande), saltando i fogli e le foto (`data-foglio`);
// - `statiDeiControlli(page, radice)`: ogni controllo sopra, premuto e a fuoco
//   da tastiera resta sopra le stesse soglie e cambia uno sfondo o un bordo
//   (`motivo` "contrasto" o "solo-testo"). La voce scelta (la scheda col suo
//   anello, il filtro premuto) si misura a riposo, così com'è.
//
// La radice è la pagina di Documenti (`main`): la barra laterale e la barra
// del titolo sono del tronco (e2e/leggibilita/tronco.spec.ts). L'avviso con
// Annulla sparisce dopo 6 secondi: negli stati dei controlli si misura solo
// lui, subito; il resto della pagina in quello stato è lo stesso degli altri.
import type { Locator, Page } from "@playwright/test";
import { leggibilita, statiDeiControlli } from "../contrasto";
import { docCard, docCards, docPanel, expect, openSection, test } from "../fixtures";

type Tema = "light" | "dark";
const TEMI: Tema[] = ["light", "dark"];
const NOME: Record<Tema, string> = { light: "in chiaro", dark: "in scuro" };

type ConFreno = Window & { __senzaClic?: boolean };

/**
 * Lo stato «premuto» di `statiDeiControlli` lascia il tasto sopra il
 * controllo, che riceve un clic: finché `__senzaClic` è acceso un
 * ascoltatore in cattura lo ferma prima dell'app, così lo stato resta com'è
 * (la domanda sul Cestino aperta, la scheda scelta, il campo del nome).
 */
async function frenaClic(page: Page) {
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

const pagina = (page: Page) => page.getByRole("main");

/** L'anteprima del pannello arrivata */
async function anteprima(page: Page) {
  const preview = docPanel(page).locator("img").first();
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
}

interface Stato {
  nome: string;
  /** Porta l'app nello stato e restituisce le radici da misurare negli stati dei controlli */
  apri: (page: Page) => Promise<Locator[]>;
}

/** Gli stati con `Task scuro: T33` nel catalogo, con i passi degli spec di design */
const STATI: Stato[] = [
  {
    nome: "una stampa scelta",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti-stampe" });
      await expect(docCards(page)).toHaveCount(28);
      await docCard(page, "relazione.pdf").click();
      await anteprima(page);
      await expect(docPanel(page).getByText("Ristampa così").first()).toBeVisible();
      return [pagina(page)];
    },
  },
  {
    nome: "una scansione scelta",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await docCard(page, "Bolletta luce").click();
      await anteprima(page);
      await expect(docPanel(page).getByText("Scansionata oggi alle 9.12", { exact: true })).toBeVisible();
      return [pagina(page)];
    },
  },
  {
    nome: "rinomina con un nome già usato",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await docCard(page, "Bolletta luce").click();
      await anteprima(page);
      const panel = docPanel(page);
      await panel.getByRole("button", { name: "Rinomina", exact: true }).click();
      await panel.getByRole("textbox").fill("Bolletta gas");
      await expect(panel.getByText("C'è già un documento con questo nome", { exact: true })).toBeVisible();
      return [docPanel(page)];
    },
  },
  {
    nome: "la domanda sul Cestino",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await docCard(page, "Bolletta luce").click();
      await anteprima(page);
      await docPanel(page).getByRole("button", { name: "Elimina", exact: true }).click();
      await expect(page.getByText("Spostare nel Cestino?", { exact: true })).toBeVisible();
      return [page.getByRole("alertdialog")];
    },
  },
  {
    nome: "l'avviso con Annulla",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await docCard(page, "Bolletta luce").click();
      await docPanel(page).getByRole("button", { name: "Elimina", exact: true }).click();
      await page.getByRole("button", { name: "Sposta nel Cestino", exact: true }).click();
      await expect(page.getByText("Bolletta luce è nel Cestino", { exact: true })).toBeVisible();
      return [pagina(page).getByRole("status").filter({ hasText: "è nel Cestino" })];
    },
  },
  {
    nome: "l'archivio vuoto",
    apri: async (page) => {
      await openSection(page, "Documenti");
      await expect(pagina(page).getByText("Qui finisce tutto quello che fai con PrintDesk", { exact: true })).toBeVisible();
      return [pagina(page)];
    },
  },
  {
    nome: "la ricerca di fattura senza risultati",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await expect(docCards(page)).toHaveCount(24);
      await pagina(page).getByRole("button", { name: /^Scansioni\s*\d+$/ }).click();
      await pagina(page).getByRole("searchbox", { name: "Cerca per nome" }).fill("fattura");
      await expect(pagina(page).getByText("Nessun documento con «fattura» nel nome", { exact: true })).toBeVisible();
      return [pagina(page)];
    },
  },
];

/** Apre lo stato nel tema, senza transizioni né animazioni */
async function apri(page: Page, tema: Tema, stato: Stato): Promise<Locator[]> {
  await page.emulateMedia({ colorScheme: tema });
  const radici = await stato.apri(page);
  await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });
  return radici;
}

test("leggibilità documenti: chiaro e scuro", async ({ page }) => {
  test.setTimeout(240_000);
  const problemi: string[] = [];

  for (const tema of TEMI) {
    for (const stato of STATI) {
      await apri(page, tema, stato);
      const chi = `${stato.nome} ${NOME[tema]}`;
      const radice = pagina(page);
      await expect(radice, `${chi}: visibile`).toBeVisible({ timeout: 10_000 });
      for (const t of await leggibilita(page, radice)) {
        problemi.push(`${chi}: «${t.testo}» ${t.colore} su ${t.fondo} = ${t.rapporto.toFixed(2)}:1 (serve ${t.soglia}:1)`);
      }
    }
  }

  expect(problemi, "testi leggibili in Documenti, in chiaro e in scuro").toEqual([]);
});

test("leggibilità documenti: stati dei controlli", async ({ page }) => {
  test.setTimeout(540_000);
  const problemi: string[] = [];

  for (const tema of TEMI) {
    for (const stato of STATI) {
      const radici = await apri(page, tema, stato);
      await frenaClic(page);
      const chi = `${stato.nome} ${NOME[tema]}`;
      for (const radice of radici) {
        await expect(radice, `${chi}: visibile`).toBeVisible({ timeout: 10_000 });
        await senzaClic(page, true);
        try {
          for (const p of await statiDeiControlli(page, radice)) {
            problemi.push(`${chi}: ${p.controllo} ${p.stato}, ${p.motivo} (${p.dettaglio})`);
          }
        } finally {
          await senzaClic(page, false);
        }
      }
    }
  }

  expect(problemi, "stati dei controlli leggibili e visibili in Documenti, in chiaro e in scuro").toEqual([]);
});
