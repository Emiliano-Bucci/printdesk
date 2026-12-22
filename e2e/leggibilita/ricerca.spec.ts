// La leggibilità della Ricerca (T28/AC3, T28/AC4), in chiaro e in scuro, negli
// stati che docs/design/catalogo/ricerca.md assegna a T28 (`Task scuro:`):
// - «Stampanti trovate»: due stampanti trovate (scenario "cp-ricerca-due"),
//   e la stessa pagina con «Scrivi il suo indirizzo» aperto (la sezione
//   «Conosci l'indirizzo?» del Collegamento);
// - «Nessuna stampante e indirizzo a mano»: «Non ho trovato stampanti», con
//   `192.168.1.20` scritto, Collega e l'errore sotto il campo
//   (scenario "cp-ricerca-nessuna").
//
// Gli aiuti sono quelli di e2e/contrasto.ts:
// - `leggibilita(page, radice)`: i testi visibili sotto soglia (4,5:1, 3:1 il
//   testo grande), fogli e foto (`data-foglio`) esclusi;
// - `statiDeiControlli(page, radice)`: i problemi degli stati sopra, premuto e
//   a fuoco, con `motivo` "contrasto" o "solo-testo".
//
// La radice è tutta l'app (`#root`): la Ricerca non ha barra laterale, la
// pagina è il pannello del saluto e la colonna con l'elenco.
import type { Locator, Page } from "@playwright/test";
import { leggibilita, statiDeiControlli } from "../contrasto";
import { addressField, connect, noAnswer, searchTitle, useThis, writeAddress } from "../aiuti/ricerca";
import { expect, openApp, test } from "../fixtures";

type Tema = "light" | "dark";
const TEMI: Tema[] = ["light", "dark"];
const NOME: Record<Tema, string> = { light: "in chiaro", dark: "in scuro" };
const ADDRESS = "192.168.1.20";

type ConFreno = Window & { __senzaClic?: boolean };

/**
 * Apre l'app nel tema senza transizioni (gli stati si leggono subito). Lo
 * stato «premuto» di `statiDeiControlli` lascia il tasto sopra il controllo,
 * che quindi riceve un clic: finché `__senzaClic` è acceso, un ascoltatore in
 * cattura sul document lo ferma prima dell'app, così la pagina resta com'è
 * (niente «Usa questa» che sceglie, niente nuova ricerca, niente Collega).
 */
async function apri(page: Page, tema: Tema, scenario: "cp-ricerca-due" | "cp-ricerca-nessuna") {
  await page.emulateMedia({ colorScheme: tema });
  await openApp(page, { scenario, savedPrinter: false });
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

/** Uno stato della Ricerca: come arrivarci, nel tema dato */
interface Stato {
  nome: string;
  /** Il titolo della pagina in quello stato */
  titolo: string;
  prepara: (page: Page, tema: Tema) => Promise<void>;
}

const STATI: Stato[] = [
  {
    nome: "stampanti trovate",
    titolo: "Ho trovato 2 stampanti",
    prepara: async (page, tema) => {
      await apri(page, tema, "cp-ricerca-due");
      await expect(searchTitle(page, "Ho trovato 2 stampanti")).toBeVisible({ timeout: 10_000 });
      await expect(useThis(page)).toHaveCount(2);
    },
  },
  {
    nome: "stampanti trovate con l'indirizzo a mano",
    titolo: "Ho trovato 2 stampanti",
    prepara: async (page, tema) => {
      await apri(page, tema, "cp-ricerca-due");
      await expect(searchTitle(page, "Ho trovato 2 stampanti")).toBeVisible({ timeout: 10_000 });
      await writeAddress(page).click();
      await expect(addressField(page)).toBeVisible();
    },
  },
  {
    nome: "nessuna stampante e indirizzo che non risponde",
    titolo: "Non ho trovato stampanti",
    prepara: async (page, tema) => {
      await apri(page, tema, "cp-ricerca-nessuna");
      await expect(searchTitle(page, "Non ho trovato stampanti")).toBeVisible({ timeout: 10_000 });
      await addressField(page).fill(ADDRESS);
      await connect(page).click();
      await expect(page.getByText(noAnswer(ADDRESS), { exact: true })).toBeVisible();
      await expect(connect(page)).toBeEnabled();
    },
  },
];

const radice = (page: Page): Locator => page.locator("#root");

test("leggibilità ricerca: chiaro e scuro", async ({ page }) => {
  test.setTimeout(120_000);
  const problemi: string[] = [];
  for (const tema of TEMI) {
    for (const s of STATI) {
      await s.prepara(page, tema);
      await page.mouse.move(1110, 710);
      for (const t of await leggibilita(page, radice(page))) {
        problemi.push(`${s.nome} ${NOME[tema]}: «${t.testo}» ${t.colore} su ${t.fondo} = ${t.rapporto.toFixed(2)}:1 (serve ${t.soglia}:1)`);
      }
    }
  }
  expect(problemi, "testi leggibili nella Ricerca, in chiaro e in scuro").toEqual([]);
});

test("leggibilità ricerca: stati dei controlli", async ({ page }) => {
  test.setTimeout(240_000);
  const problemi: string[] = [];
  for (const tema of TEMI) {
    for (const s of STATI) {
      await s.prepara(page, tema);
      const chi = `${s.nome} ${NOME[tema]}`;
      await senzaClic(page, true);
      try {
        for (const p of await statiDeiControlli(page, radice(page))) {
          problemi.push(`${chi}: ${p.controllo} ${p.stato}, ${p.motivo} (${p.dettaglio})`);
        }
      } finally {
        await senzaClic(page, false);
      }
      await expect(searchTitle(page, s.titolo), `${chi}: ancora la Ricerca dopo gli stati`).toBeVisible();
    }
  }
  expect(problemi, "stati dei controlli leggibili e visibili nella Ricerca, in chiaro e in scuro").toEqual([]);
});
