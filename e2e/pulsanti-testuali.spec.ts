// I pulsanti testuali (T43): senza fondo né bordo propri, al passaggio del
// mouse e da premuti cambia solo il colore del testo e dell'icona (token
// `ctl.ghostHover` e `ctl.ghostActive`). Si provano sulle schermate che li
// hanno, in chiaro e in scuro.
import type { Locator, Page } from "@playwright/test";
import { PRINTS_NOW } from "../src/e2e/scenarios";
import { writeAddress } from "./aiuti/ricerca";
import { printHeldAtSheet, printRejectedAtSheet } from "./aiuti/scrivania";
import { maintenanceButton, maintenanceRow, openPrinterPage } from "./aiuti/stampante";
import { aspetto, colore, esa, NOME_TEMA, rapportoFra, TEMI, uguali, type Tema } from "./aiuti/stati";
import { copyTile, desk, docCard, docPanel, expect, openApp, openSection, pill, pillWord, test, zoneWord } from "./fixtures";

/** I colori di sopra e premuto, i token `ctl.ghostHover` e `ctl.ghostActive` */
const ATTESI: Record<Tema, { sopra: string; premuto: string }> = {
  light: { sopra: "#1D3F2E", premuto: "#0F2419" },
  dark: { sopra: "#FFFFFF", premuto: "#8FBBAA" },
};

interface Scena {
  nome: string;
  /** Apre la schermata e restituisce i suoi pulsanti testuali */
  apri: (page: Page) => Promise<Locator[]>;
}

async function apriScrivania(page: Page, scenario: "documenti-stampe" | "documenti-stampe-24") {
  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario });
  await expect(pillWord(page)).toHaveText("Pronta");
}

const SCENE: Scena[] = [
  {
    nome: "Scrivania",
    apri: async (page) => {
      await apriScrivania(page, "documenti-stampe");
      return [desk(page).getByRole("button", { name: "Tutti i documenti" })];
    },
  },
  {
    nome: "Fascia della stampa da riprendere",
    apri: async (page) => {
      await apriScrivania(page, "documenti-stampe-24");
      await printRejectedAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
      return [desk(page).getByRole("button", { name: "Lascia stare", exact: true })];
    },
  },
  {
    nome: "Pillola con la stampa in corso",
    apri: async (page) => {
      await apriScrivania(page, "documenti-stampe-24");
      await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
      await pill(page).click();
      return [page.getByRole("button", { name: "Apri", exact: true })];
    },
  },
  {
    nome: "Fotocopia",
    apri: async (page) => {
      await openApp(page, { scenario: "pronta" });
      await expect(zoneWord(page)).toHaveText("Pronta", { timeout: 10_000 });
      await copyTile(page).click();
      const foglio = page.getByRole("dialog", { name: "Fotocopia" });
      return [foglio.getByRole("button", { name: "Annulla", exact: true }), foglio.getByRole("button", { name: "Chiudi", exact: true })];
    },
  },
  {
    nome: "Stampante",
    apri: async (page) => {
      await openPrinterPage(page, "stampante-colore-basso");
      return [
        page.getByRole("button", { name: "Aggiungi stampante" }),
        page.getByRole("button", { name: "Cambia stand-by e spegnimento nel pannello web" }),
      ];
    },
  },
  {
    nome: "Conferma della pulizia",
    apri: async (page) => {
      await openPrinterPage(page, "stampante-colore-basso");
      await maintenanceButton(page, "Pulisci").click();
      return [maintenanceRow(page, "Pulisci le testine").getByRole("button", { name: "Annulla", exact: true })];
    },
  },
  {
    nome: "Documenti, matita",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await docCard(page, "Bolletta luce").click();
      return [docPanel(page).getByRole("button", { name: "Rinomina", exact: true })];
    },
  },
  {
    nome: "Documenti, rinomina",
    apri: async (page) => {
      await openSection(page, "Documenti", { scenario: "documenti" });
      await docCard(page, "Bolletta luce").click();
      await docPanel(page).getByRole("button", { name: "Rinomina", exact: true }).click();
      return [docPanel(page).getByRole("button", { name: "Annulla", exact: true })];
    },
  },
  {
    nome: "Ricerca",
    apri: async (page) => {
      await openApp(page, { scenario: "cp-ricerca-due", savedPrinter: false });
      await expect(page.getByRole("button", { name: "Usa questa" })).toHaveCount(2, { timeout: 10_000 });
      return [page.getByRole("button", { name: "Cerca di nuovo" }), writeAddress(page)];
    },
  },
  {
    nome: "Pagina dei controlli",
    apri: async (page) => {
      await page.goto("/?controlli");
      return [page.locator('[data-controllo="testo"][data-stato="riposo"]')];
    },
  },
];

/** Toglie mouse e fuoco, senza che il clic arrivi all'app */
async function aRiposo(page: Page) {
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

/**
 * Il fuoco dalla tastiera su un pulsante dell'app: Maiusc+Tab e Tab lo
 * riportano lì. Su WebKit il Tab da solo salta i pulsanti (come Safari) e serve
 * Opzione+Tab, salvo nei fogli che muovono il fuoco a mano: si provano i due.
 */
async function fuocoDaTastiera(page: Page, el: Locator, webkit: boolean) {
  for (const opzione of webkit ? ["", "Alt+"] : [""]) {
    await el.focus();
    await page.keyboard.press(`${opzione}Shift+Tab`);
    await page.keyboard.press(`${opzione}Tab`);
    if (await el.evaluate((e) => e === document.activeElement && e.matches(":focus-visible"))) return true;
  }
  return false;
}

/** Quello che si guarda di un pulsante nello stato di adesso */
async function guarda(el: Locator) {
  const visto = await aspetto(el);
  const proprio = await el.evaluate((e) => {
    const s = getComputedStyle(e);
    const icona = e.querySelector("svg");
    return { fondo: s.backgroundColor, ombra: s.boxShadow, testo: s.color, icona: icona && getComputedStyle(icona).color };
  });
  return { ...visto, proprio };
}

type Stato = Awaited<ReturnType<typeof guarda>>;

/**
 * Apre la scena una volta, la porta nei due temi (l'app segue il Mac anche da
 * aperta) e chiama `prova` su ogni pulsante, con riposo, sopra e premuto.
 */
async function perOgniPulsante(page: Page, scena: Scena, prova: (chi: string, tema: Tema, el: Locator, stati: Record<"riposo" | "sopra" | "premuto", Stato>) => Promise<void> | void) {
  await page.emulateMedia({ colorScheme: TEMI[0] });
  const pulsanti = await scena.apri(page);
  await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });
  // Il tasto premuto e poi lasciato altrove non deve fare niente
  await page.evaluate(() =>
    document.addEventListener(
      "click",
      (e) => {
        e.stopImmediatePropagation();
        e.preventDefault();
      },
      true,
    ),
  );
  for (const tema of TEMI) {
    await page.emulateMedia({ colorScheme: tema });
    for (const [i, el] of pulsanti.entries()) {
      const chi = `${scena.nome}, pulsante ${i + 1} ${NOME_TEMA[tema]}`;
      await expect(el, chi).toBeVisible({ timeout: 10_000 });
      await aRiposo(page);
      const riposo = await guarda(el);
      await el.hover();
      const sopra = await guarda(el);
      await page.mouse.down();
      const premuto = await guarda(el);
      await aRiposo(page);
      await prova(chi, tema, el, { riposo, sopra, premuto });
    }
  }
}

for (const scena of SCENE) {
  test(`pulsanti testuali: solo il colore — ${scena.nome}`, async ({ page }) => {
    const problemi: string[] = [];
    await perOgniPulsante(page, scena, (chi, tema, _el, stati) => {
      for (const nome of ["riposo", "sopra", "premuto"] as const) {
        const s = stati[nome];
        if (colore(s.proprio.fondo)?.a !== 0) problemi.push(`${chi}, ${nome}: ha uno sfondo (${s.proprio.fondo})`);
        if (s.proprio.ombra !== "none" || s.bordi.length > 0) problemi.push(`${chi}, ${nome}: ha un bordo`);
        if (s.proprio.icona && s.proprio.icona !== s.proprio.testo) problemi.push(`${chi}, ${nome}: l'icona non ha il colore del testo`);
      }
      for (const nome of ["sopra", "premuto"] as const) {
        const atteso = ATTESI[tema][nome];
        const visto = stati[nome].testo;
        if (!uguali(visto, colore(atteso))) problemi.push(`${chi}, ${nome}: testo ${visto ? esa(visto) : "?"}, atteso ${atteso}`);
      }
    });
    expect(problemi).toEqual([]);
  });
}

for (const scena of SCENE) {
  test(`pulsanti testuali: contrasto — ${scena.nome}`, async ({ page }) => {
    const problemi: string[] = [];
    await perOgniPulsante(page, scena, (chi, _tema, _el, stati) => {
      for (const nome of ["sopra", "premuto"] as const) {
        const { testo, sfondo } = stati[nome];
        const r = testo ? rapportoFra(testo, sfondo) : 0;
        if (r < 4.5) problemi.push(`${chi}, ${nome}: ${r.toFixed(2)}:1 su ${esa(sfondo)}`);
        if (uguali(testo, stati.riposo.testo)) problemi.push(`${chi}, ${nome}: stesso colore del riposo`);
      }
      if (uguali(stati.sopra.testo, stati.premuto.testo)) problemi.push(`${chi}: sopra e premuto hanno lo stesso colore`);
    });
    expect(problemi).toEqual([]);
  });
}

test("pulsanti testuali: contrasto — fondi delle fasce", async ({ page }) => {
  const problemi: string[] = [];
  // I fondi delle fasce, anche dove oggi non c'è un pulsante testuale
  for (const tema of TEMI) {
    await page.emulateMedia({ colorScheme: tema });
    await page.goto("/?controlli");
    for (const fascia of ["rosso", "ambra", "blu"]) {
      const fondo = await page.evaluate((nome) => {
        const prova = document.createElement("span");
        prova.style.color = `var(--colors-band-${nome})`;
        document.body.append(prova);
        const c = getComputedStyle(prova).color;
        prova.remove();
        return c;
      }, fascia);
      for (const nome of ["sopra", "premuto"] as const) {
        const r = rapportoFra(colore(ATTESI[tema][nome])!, colore(fondo)!);
        if (r < 4.5) problemi.push(`fascia ${fascia} ${NOME_TEMA[tema]}, ${nome}: ${r.toFixed(2)}:1`);
      }
    }
  }
  expect(problemi).toEqual([]);
});

for (const scena of SCENE) {
  test(`pulsanti testuali: anello del fuoco — ${scena.nome}`, async ({ page, browserName }) => {
    const problemi: string[] = [];
    await perOgniPulsante(page, scena, async (chi, _tema, el) => {
      if (!(await fuocoDaTastiera(page, el, browserName === "webkit"))) {
        problemi.push(`${chi}: non prende il fuoco dalla tastiera`);
        return;
      }
      const { outline } = await aspetto(el);
      if (outline.stile !== "solid" || Math.abs(outline.spessore - 2) > 0.5) problemi.push(`${chi}: anello ${outline.stile} di ${outline.spessore} px`);
    });
    expect(problemi).toEqual([]);
  });
}
