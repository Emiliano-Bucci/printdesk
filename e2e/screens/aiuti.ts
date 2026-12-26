// Gli aiuti comuni agli screenshot di confronto di e2e/screens/<area>.spec.ts.
//
// Aggiornare i riferimenti dopo un cambio voluto: pnpm test:e2e:update
import type { Page } from "@playwright/test";
import { expect } from "../fixtures";
import { writeBoardVersion } from "../aiuti/design";

/** Ora e tempi relativi cambiano a ogni giro: si coprono */
// Solo il testo visibile (non quello nei dettagli chiusi) e non l'etichetta fissa "Ultimo contatto".
// Anche il dettaglio della pillola ("ultimo contatto oggi alle 23:19"), minuscolo
const moving = (page: Page) =>
  [page.getByText(/^Aggiornato alle/), page.getByText(/^Ultimo contatto /i)].map((l) => l.filter({ visible: true }));

export async function snap(page: Page, name: string) {
  await writeBoardVersion(page);
  await expect(page).toHaveScreenshot(`${name}.png`, { mask: moving(page) });
}

/** Le immagini dell'editor (miniature, più l'anteprima se c'è) tutte disegnate: pdf.js arriva dopo il conteggio */
export async function pagesDrawn(page: Page, images: number) {
  const drawn = () =>
    page
      .getByRole("main")
      .locator("img")
      .evaluateAll((els) => els.map((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0));
  await expect.poll(drawn, { timeout: 10_000 }).toEqual(Array(images).fill(true));
}
