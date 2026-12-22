// Gli stati dei controlli in chiaro e in scuro (T25), sulla pagina di prova
// `/?controlli` (src/e2e/controlli.tsx): sopra, premuto, scelto, fuoco da
// tastiera e spento cambiano lo sfondo o il bordo come nelle tavole
// `cp/stati.html` e `cp/stati-scuro.html`, i cui valori stanno nel catalogo
// (docs/design/catalogo/sistema.md, «Stati dei controlli»). La pagina di prova
// e i suoi attributi sono descritti in e2e/aiuti/stati.ts.
//
// Gli aiuti di contrasto (e2e/contrasto.ts, li usano anche i task scuri):
// - `leggibilita(page, radice)` restituisce i testi visibili sotto soglia;
// - `statiDeiControlli(page, radice)` porta ogni controllo sopra, premuto e a
//   fuoco e restituisce i problemi, ognuno con `motivo`: "solo-testo" (in uno
//   stato cambia solo il colore del testo) o "contrasto" (un testo sotto soglia).
// Si importano dentro le prove che li usano.
import type { Locator } from "@playwright/test";
import {
  aRiposo,
  apriControlli,
  aspetto,
  attesiDalCatalogo,
  differenze,
  esa,
  esemplare,
  fuocoDaTastiera,
  NOME_TEMA,
  radice,
  rapportoFra,
  soloTesto,
  TEMI,
  uguali,
  type Aspetto,
} from "./aiuti/stati";
import { expect, test } from "./fixtures";

const PULSANTI = ["principale", "secondario", "testo", "pericolo"];
const VOCI_RIGHE_SEGMENTI = ["voce", "riga", "segmento"];
const CAMPI_MENU_CASELLE = ["campo", "menu", "interruttore", "casella"];
/** I controlli con l'anello del fuoco (il campo a fuoco cambia il bordo, come nella tavola) */
const CON_ANELLO = ["principale", "secondario", "testo", "pericolo", "segmento", "menu", "interruttore", "voce", "riga", "casella"];

/** Confronta con il catalogo tutti gli stati dei controlli dati, in chiaro e in scuro */
async function controllaStati(page: Parameters<typeof apriControlli>[0], controlli: string[]) {
  const righe = attesiDalCatalogo().filter((a) => controlli.includes(a.controllo));
  for (const c of controlli) expect(righe.some((r) => r.controllo === c), `il catalogo ha gli stati di "${c}"`).toBe(true);
  const problemi: string[] = [];
  for (const tema of TEMI) {
    await apriControlli(page, tema);
    for (const riga of righe) problemi.push(...(await differenze(page, tema, riga)));
  }
  return problemi;
}

/** I valori di una riga del catalogo, per i colori che il criterio nomina */
function rigaDelCatalogo(controllo: string, stato: string) {
  const riga = attesiDalCatalogo().find((a) => a.controllo === controllo && a.stato === stato);
  expect(riga, `il catalogo ha la riga ${controllo} ${stato}`).toBeTruthy();
  return riga?.valori;
}

/** Quello che le prove leggono di un problema di `statiDeiControlli` */
type Problema = { motivo: string };

/** Sfondo, bordi e anello uguali: lo stato non si vede se non dal colore del testo */
const stessoFondo = (a: Aspetto, b: Aspetto) =>
  uguali(a.sfondo, b.sfondo) &&
  a.bordi.length === b.bordi.length &&
  a.bordi.every((c, i) => uguali(c, b.bordi[i])) &&
  a.outline.stile === b.outline.stile;

test("stati: pulsanti", async ({ page }) => {
  test.setTimeout(90_000);
  const problemi = await controllaStati(page, PULSANTI);

  // Sopra e premuto cambiano lo sfondo o il bordo, mai solo il testo; il
  // pulsante testuale è l'eccezione (T43): cambia il testo e non lo sfondo
  for (const tema of TEMI) {
    await apriControlli(page, tema);
    for (const c of PULSANTI) {
      const el = esemplare(page, c, "riposo");
      if ((await el.count()) === 0) continue;
      await aRiposo(page);
      const riposo = await aspetto(el);
      const controlla = async (stato: string) => {
        const ora = await aspetto(el);
        if (c !== "testo") {
          if (stessoFondo(riposo, ora)) problemi.push(`${c} ${stato} ${NOME_TEMA[tema]}: cambia solo il testo`);
          return;
        }
        if (!stessoFondo(riposo, ora)) problemi.push(`${c} ${stato} ${NOME_TEMA[tema]}: cambia lo sfondo o il bordo`);
        if (uguali(riposo.testo, ora.testo)) problemi.push(`${c} ${stato} ${NOME_TEMA[tema]}: il testo non cambia`);
      };
      await el.hover();
      await controlla("sopra");
      await page.mouse.down();
      await controlla("premuto");
      await aRiposo(page);
    }
  }
  expect(problemi, "pulsanti come nella tavola Stati").toEqual([]);
});

test("stati: voci, righe e segmenti", async ({ page }) => {
  test.setTimeout(90_000);
  // I colori della voce scelta che il criterio nomina sono quelli del catalogo
  expect(rigaDelCatalogo("voce", "scelto"), "voce scelta nel catalogo come nel criterio").toEqual({
    light: { sfondo: "#2E5B44", bordo: null, testo: "#FFFFFF" },
    dark: { sfondo: "#E3E2DA", bordo: null, testo: "#161C1A" },
  });
  expect(await controllaStati(page, VOCI_RIGHE_SEGMENTI), "voci, righe e segmenti come nella tavola Stati").toEqual([]);
});

test("stati: campi, menu e caselle", async ({ page }) => {
  test.setTimeout(90_000);
  // Il bordo del campo con un errore che il criterio nomina è quello del catalogo
  const errore = rigaDelCatalogo("campo", "errore");
  expect([errore?.light.bordo, errore?.dark.bordo], "bordo del campo con errore nel catalogo come nel criterio").toEqual(["#B53A0A", "#F08A5D"]);
  expect(await controllaStati(page, CAMPI_MENU_CASELLE), "campi, menu, interruttori e caselle come nella tavola Stati").toEqual([]);
});

test("stati: anello del fuoco", async ({ page }) => {
  test.setTimeout(90_000);
  const problemi: string[] = [];
  for (const tema of TEMI) {
    await apriControlli(page, tema);
    for (const c of CON_ANELLO) {
      const chi = `${c} ${NOME_TEMA[tema]}`;
      const el = esemplare(page, c, "riposo");
      if ((await el.count()) === 0) {
        problemi.push(`${chi}: nella pagina di prova manca l'esemplare a riposo`);
        continue;
      }
      await aRiposo(page);
      if (!(await fuocoDaTastiera(page, el))) {
        problemi.push(`${chi}: non prende il fuoco dalla tastiera`);
        continue;
      }
      const { outline, sfondo, fondoIntorno } = await aspetto(el);
      // L'anello sta a 2 px dal controllo; la voce della barra laterale può
      // averlo dentro (−2 px), dove la barra taglierebbe quello fuori
      const scostamenti = c === "voce" ? [2, -2] : [2];
      if (outline.stile === "none" || Math.abs(outline.spessore - 2) > 0.5) problemi.push(`${chi}: anello ${outline.stile} di ${outline.spessore} px, non di 2 px`);
      else if (!scostamenti.some((s) => Math.abs(outline.scostamento - s) <= 0.5)) problemi.push(`${chi}: anello a ${outline.scostamento} px, non a 2 px`);
      else {
        const intorno = outline.scostamento < 0 ? sfondo : fondoIntorno;
        const r = outline.colore ? rapportoFra(outline.colore, intorno) : 0;
        if (r < 3) problemi.push(`${chi}: anello ${outline.colore ? esa(outline.colore) : "?"} su ${esa(intorno)}, contrasto ${r.toFixed(2)} sotto 3:1`);
      }
    }

    // Con il clic del mouse l'anello non compare
    for (const c of CON_ANELLO) {
      const el = esemplare(page, c, "riposo");
      if ((await el.count()) === 0) continue;
      await aRiposo(page);
      await el.click();
      const { outline } = await aspetto(el);
      if (outline.stile !== "none" && outline.spessore > 0) problemi.push(`${c} ${NOME_TEMA[tema]}: dopo un clic c'è l'anello (${outline.stile} ${outline.spessore} px)`);
    }
  }
  expect(problemi, "l'anello del fuoco da tastiera").toEqual([]);
});

test("stati: leggibili in chiaro e in scuro", async ({ page }) => {
  test.setTimeout(120_000);
  const { leggibilita, statiDeiControlli } = await import("./contrasto");

  for (const tema of TEMI) {
    await apriControlli(page, tema);
    // Riposo, scelto, acceso, spento ed errore: gli esemplari come sono
    expect(await leggibilita(page, radice(page)), `testi leggibili ${NOME_TEMA[tema]}`).toEqual([]);
    // Sopra, premuto e a fuoco
    const stati = await statiDeiControlli(page, radice(page));
    expect(
      stati.filter((p: Problema) => p.motivo === "contrasto"),
      `testi leggibili sopra, premuti e a fuoco ${NOME_TEMA[tema]}`,
    ).toEqual([]);
  }

  // L'aiuto vede davvero i testi illeggibili: grigio chiaro su bianco, e un
  // grigio #767676 su un velo nero al 50% sopra il bianco (leggibile sul
  // bianco e sul nero, illeggibile solo sul grigio che fa il velo composto);
  // i fogli (`data-foglio`) non si contano
  await apriControlli(page, "light");
  await page.evaluate(() => {
    const box = document.createElement("div");
    box.innerHTML = `
      <div data-prova="illeggibile" style="background:#FFFFFF;padding:8px">
        <p style="color:#BBBBBB;font-size:14px;margin:0">Grigio chiaro su bianco</p>
      </div>
      <div data-prova="velo" style="background:#FFFFFF;padding:8px">
        <div style="background:rgba(0,0,0,0.5);padding:4px">
          <p style="color:#767676;font-size:14px;margin:0">Grigio sul velo</p>
        </div>
      </div>
      <div data-prova="foglio" style="background:#FFFFFF;padding:8px">
        <div data-foglio style="background:#FFFFFF"><p style="color:#EEEEEE;font-size:14px;margin:0">Testo del foglio</p></div>
      </div>`;
    document.body.append(box);
  });
  const vede = async (l: Locator) => (await leggibilita(page, l)).length;
  expect(await vede(page.locator('[data-prova="illeggibile"]')), "il grigio chiaro su bianco è sotto soglia").toBeGreaterThan(0);
  expect(await vede(page.locator('[data-prova="velo"]')), "il testo sul velo trasparente si misura sul fondo composto").toBeGreaterThan(0);
  expect(await vede(page.locator('[data-prova="foglio"]')), "i testi dei fogli non si contano").toBe(0);
});

test("stati: l'aiuto trova i controlli che cambiano solo il testo", async ({ page }) => {
  test.setTimeout(120_000);
  const { statiDeiControlli } = await import("./contrasto");

  for (const tema of TEMI) {
    await apriControlli(page, tema);
    await expect(soloTesto(page), "l'esemplare che cambia solo il testo").toBeVisible();
    const sbagliato = await statiDeiControlli(page, soloTesto(page));
    expect(
      sbagliato.some((p: Problema) => p.motivo === "solo-testo"),
      `l'esemplare solo-testo segnalato ${NOME_TEMA[tema]}: ${JSON.stringify(sbagliato)}`,
    ).toBe(true);

    const veri = await statiDeiControlli(page, radice(page));
    expect(
      veri.filter((p: Problema) => p.motivo === "solo-testo"),
      `i controlli veri ${NOME_TEMA[tema]} non cambiano solo il testo`,
    ).toEqual([]);
  }
});
