// La «forma» di un controllo, per non misurare due volte la stessa cosa
// (e2e/transizioni.spec.ts ed e2e/leggibilita/tutte.spec.ts): tag, classi e
// attributi di stato suoi e delle sue parti. Due controlli della stessa forma
// sullo stesso fondo hanno gli stessi colori in ogni stato.
import type { Page } from "@playwright/test";

declare global {
  interface Window {
    /** Con `conAntenati` anche la catena di chi lo contiene: due forme uguali nella stessa pagina */
    __forma: (e: Element, conAntenati?: boolean) => string;
  }
}

/** Mette `window.__forma` nella pagina (le funzioni di `evaluate` non possono importare) */
export const installaForma = (page: Page) =>
  page.evaluate(() => {
    const pezzo = (e: Element) =>
      `${e.tagName}|${e.getAttribute("class") ?? ""}|${[...e.attributes]
        // Non i segni messi dalle prove stesse
        .filter((a) => /^(aria-(pressed|checked|selected|current|expanded|invalid|disabled)|data-(?!tz|stati|prova)|type|disabled)/.test(a.name))
        .map((a) => `${a.name}=${a.value}`)
        .join()}|${(e as HTMLInputElement).checked ?? ""}`;
    window.__forma = (e, conAntenati = false) => {
      const su: string[] = [];
      if (conAntenati) for (let n = e.parentElement; n; n = n.parentElement) su.push(pezzo(n));
      return [pezzo(e), ...[...e.querySelectorAll("*")].map(pezzo), ...su].join(";");
    };
  });
