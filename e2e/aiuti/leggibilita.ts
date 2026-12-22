// I test di leggibilità di un'area, uno per ogni voce del catalogo con
// `Task scuro:`, con i nomi che il piano chiede e che T23 confronta con il
// catalogo: `leggibilità <area>: chiaro e scuro — <titolo della voce>` e
// `leggibilità <area>: stati dei controlli — <titolo della voce>`.
//
// Gli aiuti di misura sono quelli di e2e/contrasto.ts:
// - `leggibilita(page, radice)`: i testi visibili sotto soglia (4,5:1, 3:1 il
//   testo grande), saltando i fogli e le foto (`data-foglio`);
// - `statiDeiControlli(page, radice)`: ogni controllo sopra, premuto e a fuoco
//   da tastiera resta sopra le stesse soglie e cambia uno sfondo o un bordo.
import type { Locator, Page } from "@playwright/test";
import { leggibilita, statiDeiControlli } from "../contrasto";
import { expect, test } from "../fixtures";

const TEMI = ["light", "dark"] as const;
type Tema = (typeof TEMI)[number];
const NOME: Record<Tema, string> = { light: "in chiaro", dark: "in scuro" };

/** Porta l'app nello stato e restituisce le radici da misurare negli stati dei controlli */
type Apri = (page: Page) => Promise<Locator[]>;

export interface Voce {
  /** Il titolo della voce nel catalogo (`### …`), uguale lettera per lettera */
  voce: string;
  /** Come arrivarci; più d'uno se la voce ha più aspetti (la Ricerca con e senza l'indirizzo a mano) */
  apri: Apri | Apri[];
}

type ConFreno = Window & { __senzaClic?: boolean };

/**
 * Lo stato «premuto» di `statiDeiControlli` lascia il tasto sopra il
 * controllo, che riceve un clic: finché `__senzaClic` è acceso un ascoltatore
 * in cattura lo ferma prima dell'app, così lo stato resta com'è (una conferma
 * aperta non si conferma da sola).
 */
export async function frenaClic(page: Page) {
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

export const senzaClic = (page: Page, acceso: boolean) =>
  page.evaluate((on) => {
    (window as ConFreno).__senzaClic = on;
  }, acceso);

/** Apre la voce nel tema, senza transizioni né animazioni */
async function apriVoce(page: Page, tema: Tema, apri: Apri): Promise<Locator[]> {
  await page.emulateMedia({ colorScheme: tema });
  const radici = await apri(page);
  await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });
  return radici;
}

/** Registra i due test di ogni voce; `pagina` è la radice di cui si leggono tutti i testi */
export function provaLeggibilita(area: string, voci: Voce[], pagina: (page: Page) => Locator) {
  for (const voce of voci) {
    const aspetti = [voce.apri].flat();
    test(`leggibilità ${area}: chiaro e scuro — ${voce.voce}`, async ({ page }) => {
      test.setTimeout(60_000);
      const problemi: string[] = [];
      for (const tema of TEMI) {
        for (const apri of aspetti) {
          await apriVoce(page, tema, apri);
          await expect(pagina(page), `${NOME[tema]}: visibile`).toBeVisible({ timeout: 10_000 });
          for (const t of await leggibilita(page, pagina(page))) {
            problemi.push(`${NOME[tema]}: «${t.testo}» ${t.colore} su ${t.fondo} = ${t.rapporto.toFixed(2)}:1 (serve ${t.soglia}:1)`);
          }
        }
      }
      expect(problemi, "testi leggibili, in chiaro e in scuro").toEqual([]);
    });

    test(`leggibilità ${area}: stati dei controlli — ${voce.voce}`, async ({ page }) => {
      test.setTimeout(180_000);
      const problemi: string[] = [];
      for (const tema of TEMI) {
        for (const apri of aspetti) {
          const radici = await apriVoce(page, tema, apri);
          await frenaClic(page);
          for (const radice of radici) {
            await expect(radice, `${NOME[tema]}: visibile`).toBeVisible({ timeout: 10_000 });
            await senzaClic(page, true);
            try {
              for (const p of await statiDeiControlli(page, radice)) {
                problemi.push(`${NOME[tema]}: ${p.controllo} ${p.stato}, ${p.motivo} (${p.dettaglio})`);
              }
            } finally {
              await senzaClic(page, false);
            }
          }
        }
      }
      expect(problemi, "stati dei controlli leggibili e visibili, in chiaro e in scuro").toEqual([]);
    });
  }
}
