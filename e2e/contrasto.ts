// Gli aiuti di contrasto delle prove e2e (T25; li usano anche i task scuri e
// T22), sopra il calcolo WCAG di src/lib/contrasto.ts:
// - `leggibilita(page, radice)`: i testi visibili sotto `radice` che non
//   arrivano alla soglia (4,5:1, oppure 3:1 da 24 px o da 18,66 px in
//   grassetto) sul fondo che si vede sotto, composto dai livelli trasparenti
//   fino al primo opaco. Si saltano i fogli, le miniature e le foto: gli
//   elementi con l'attributo `data-foglio` e quello che contengono;
// - `statiDeiControlli(page, radice)`: porta ogni controllo sotto `radice`
//   (anche `radice` stessa, se è un controllo) sopra, premuto e a fuoco da
//   tastiera; in ogni stato ripete il controllo del contrasto dei suoi testi e
//   confronta sfondo, bordo, `outline` e `box-shadow` calcolati con quelli a
//   riposo: segnala gli stati in cui cambia solo il colore del testo. Fanno
//   eccezione i pulsanti testuali (T43): un pulsante o un link senza fondo né
//   bordo propri che sopra prende `ctl.ghostHover` e premuto `ctl.ghostActive`.
import type { Locator, Page } from "@playwright/test";
import { fondoComposto, leggiColore, rapporto, soglia, type Rgba } from "../src/lib/contrasto";

/** Un testo sotto soglia */
export interface TestoIlleggibile {
  testo: string;
  colore: string;
  /** Il fondo composto, come #RRGGBB */
  fondo: string;
  rapporto: number;
  soglia: number;
}

/** Un problema di uno stato di un controllo */
export interface ProblemaDiStato {
  motivo: "solo-testo" | "contrasto";
  controllo: string;
  stato: "riposo" | "sopra" | "premuto" | "fuoco";
  dettaglio: string;
}

/** Un testo come lo raccoglie la pagina: il colore, i fondi dal più vicino in giù, la misura */
interface TestoVisto {
  testo: string;
  colore: string;
  fondi: string[];
  size: number;
  weight: number;
}

const esa = (c: Rgba) =>
  `#${[c.r, c.g, c.b]
    .map((v) => Math.round(v).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;

/** I testi visibili dentro `root` (nella pagina: la funzione si serializza, niente riferimenti esterni) */
function raccogliTesti(root: Element): TestoVisto[] {
  const out: TestoVisto[] = [];
  const fondi = (from: Element) => {
    const f: string[] = [];
    for (let n: Element | null = from; n; n = n.parentElement) f.push(getComputedStyle(n).backgroundColor);
    return f;
  };
  const opacita = (el: Element) => {
    let o = 1;
    for (let n: Element | null = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
    return o;
  };
  const visibile = (el: Element) => {
    const o = opacita(el);
    // Non hanno una soglia i trasparenti del tutto e gli spenti sbiaditi (bloccati
    // di proposito, come nelle tavole); uno spento a opacità piena si legge
    if (el.closest("[data-foglio]") || o === 0 || (o < 1 && el.closest(":disabled, [aria-disabled=true]"))) return false;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.display === "none") return false;
    const r = el.getBoundingClientRect();
    // I testi solo per il lettore di schermo (1 px, ritagliati) non si vedono
    return r.width > 1 && r.height > 1;
  };
  // Con `opacity` sulla catena il colore e il fondo che si vedono si compongono
  // gruppo per gruppo, dal testo in su, sul bianco (rgba con alfa moltiplicata)
  const tela = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const rgba = (colore: string) => {
    tela.clearRect(0, 0, 1, 1);
    tela.fillStyle = colore;
    tela.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = tela.getImageData(0, 0, 1, 1).data;
    return [(r * a) / 255, (g * a) / 255, (b * a) / 255, a / 255];
  };
  const sopra = (davanti: number[], dietro: number[]) => davanti.map((v, i) => v + dietro[i] * (1 - davanti[3]));
  const sbiaditi = (el: Element, colore: string) => {
    let testo = rgba(colore);
    let fondo = [0, 0, 0, 0];
    for (let n: Element | null = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      const o = Number(s.opacity);
      testo = sopra(testo, rgba(s.backgroundColor)).map((v) => v * o);
      fondo = sopra(fondo, rgba(s.backgroundColor)).map((v) => v * o);
    }
    const [c, f] = [testo, fondo].map((x) => `rgb(${sopra(x, [255, 255, 255, 1]).slice(0, 3).map(Math.round).join(", ")})`);
    return { colore: c, fondi: [f] };
  };
  const aggiungi = (el: Element, testo: string) => {
    const s = getComputedStyle(el);
    const visti = opacita(el) < 1 ? sbiaditi(el, s.color) : { colore: s.color, fondi: fondi(el) };
    out.push({ testo: testo.slice(0, 60), ...visti, size: parseFloat(s.fontSize), weight: Number(s.fontWeight) || 400 });
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const testo = (n.textContent ?? "").trim();
    const el = n.parentElement;
    if (!testo || !el || !visibile(el)) continue;
    if (el.closest("svg, style, script, option")) continue;
    aggiungi(el, testo);
  }
  // I valori scritti nei campi e la scelta dei menu nativi
  const campi = [root, ...root.querySelectorAll("input, textarea, select")].filter((e) => e.matches("input, textarea, select"));
  for (const c of campi) {
    if (!visibile(c)) continue;
    if (c instanceof HTMLSelectElement) {
      const t = c.selectedOptions[0]?.textContent?.trim();
      if (t) aggiungi(c, t);
    } else if (c instanceof HTMLInputElement || c instanceof HTMLTextAreaElement) {
      const tipo = c instanceof HTMLInputElement ? c.type : "textarea";
      if (["checkbox", "radio", "range", "color", "file", "hidden", "button", "submit", "reset", "image"].includes(tipo)) continue;
      if (c.value.trim()) aggiungi(c, c.value.trim());
    }
  }
  return out;
}

/** Dei testi raccolti, quelli sotto soglia */
function sottoSoglia(testi: TestoVisto[]): TestoIlleggibile[] {
  const out: TestoIlleggibile[] = [];
  for (const t of testi) {
    const r = rapporto(t.colore, t.fondi);
    const min = soglia(t.size, t.weight);
    // Un centesimo di tolleranza per gli arrotondamenti dei colori calcolati
    if (r + 0.01 < min) out.push({ testo: t.testo, colore: t.colore, fondo: esa(fondoComposto(t.fondi)), rapporto: Math.round(r * 100) / 100, soglia: min });
  }
  return out;
}

/** I testi visibili sotto `radice` che non arrivano alla soglia WCAG AA sul fondo che si vede */
export async function leggibilita(page: Page, radice: Locator): Promise<TestoIlleggibile[]> {
  void page;
  const testi = await radice.first().evaluate(raccogliTesti);
  return sottoSoglia(testi);
}

// ---------------------------------------------------------------------------
// Gli stati dei controlli

/** I controlli interattivi, per gli stati e per le transizioni */
export const CONTROLLI = [
  "button",
  "a[href]",
  "input:not([type=hidden]):not([type=file])",
  "select",
  "textarea",
  "summary",
  '[role="button"]',
  '[role="link"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="tab"]',
  '[role="option"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");
const SEGNO = "data-stati-dei-controlli";

/** Quello che si confronta fra due stati: il fondo composto, le linee intorno e il colore del testo */
interface Aspetto {
  fondo: string;
  linee: string;
  testo: Rgba | null;
  /** Un pulsante o un link senza fondo, bordo né ombra propri */
  nudo: boolean;
}

/** I colori del testo dei pulsanti testuali nel tema di adesso: sopra e premuto */
async function coloriTestuali(page: Page) {
  const [sopra, premuto] = await page.evaluate(() =>
    ["hover", "active"].map((stato) => {
      const nome = `--colors-ctl-ghost-${stato}`;
      // Senza il token il testo prenderebbe il colore del body, e la prova passerebbe per caso
      if (!getComputedStyle(document.documentElement).getPropertyValue(nome).trim()) throw new Error(`manca il colore ${nome}`);
      const prova = document.createElement("span");
      prova.style.color = `var(${nome})`;
      document.body.append(prova);
      const colore = getComputedStyle(prova).color;
      prova.remove();
      return colore;
    }),
  );
  return { sopra: leggiColore(sopra), premuto: leggiColore(premuto) };
}

async function aspettoDi(el: Locator): Promise<{ aspetto: Aspetto; testi: TestoVisto[] }> {
  const raw = await el.evaluate((e) => {
    const s = getComputedStyle(e);
    const fondi: string[] = [];
    for (let n: Element | null = e; n; n = n.parentElement) fondi.push(getComputedStyle(n).backgroundColor);
    const lati = ["top", "right", "bottom", "left"].map((l) => {
      const w = parseFloat(s.getPropertyValue(`border-${l}-width`));
      const stile = s.getPropertyValue(`border-${l}-style`);
      return w > 0 && stile !== "none" && stile !== "hidden" ? `${w} ${stile} ${s.getPropertyValue(`border-${l}-color`)}` : "-";
    });
    return {
      fondi,
      lati: lati.join("|"),
      outline: { stile: s.outlineStyle, w: parseFloat(s.outlineWidth) || 0, off: s.outlineOffset, c: s.outlineColor },
      boxShadow: s.boxShadow,
      testo: s.color,
      fondo: s.backgroundColor,
      bottone: e.matches("button, a[href], [role=button]"),
    };
  });
  const testi = await el.evaluate(raccogliTesti);
  // Un contorno trasparente (l'`outline: none` di Panda) non si vede: vale come nessuno
  const o = raw.outline;
  const outline = o.stile === "none" || o.w === 0 || (leggiColore(o.c)?.a ?? 1) === 0 ? "-" : `${o.stile} ${o.w} ${o.off} ${o.c}`;
  const nudo = raw.bottone && leggiColore(raw.fondo)?.a === 0 && raw.lati === "-|-|-|-" && raw.boxShadow === "none";
  return {
    aspetto: { fondo: esa(fondoComposto(raw.fondi)), linee: `${raw.lati} / ${outline} / ${raw.boxShadow}`, testo: leggiColore(raw.testo), nudo },
    testi,
  };
}

const stessoColore = (a: Rgba | null, b: Rgba | null) =>
  !!a && !!b && Math.abs(a.r - b.r) <= 2 && Math.abs(a.g - b.g) <= 2 && Math.abs(a.b - b.b) <= 2 && Math.abs(a.a - b.a) <= 0.02;

/** Toglie mouse e fuoco dai controlli */
async function aRiposo(page: Page) {
  await page.mouse.up();
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
}

/**
 * Porta ogni controllo sotto `radice` sopra, premuto e a fuoco da tastiera e
 * restituisce i problemi: `solo-testo` (in quello stato cambia solo il colore
 * del testo) e `contrasto` (un suo testo sotto soglia in quello stato).
 */
export async function statiDeiControlli(page: Page, radice: Locator): Promise<ProblemaDiStato[]> {
  // Senza transizioni i colori si leggono subito
  await page.evaluate(() => {
    if (document.getElementById("stati-senza-transizioni")) return;
    const st = document.createElement("style");
    st.id = "stati-senza-transizioni";
    st.textContent = "*,*::before,*::after{transition:none!important}";
    document.head.append(st);
  });
  const nomi = await radice.first().evaluate(
    (root, { sel, segno }) => {
      const tutti = [root, ...root.querySelectorAll(sel)].filter((e) => e.matches(sel));
      const visti = tutti.filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
      });
      return visti.map((e, i) => {
        e.setAttribute(segno, String(i));
        const d = e.getAttribute("data-controllo");
        const nome = d ? `${d} ${e.getAttribute("data-stato") ?? ""}`.trim() : (e.getAttribute("aria-label") ?? e.textContent ?? e.tagName).trim().slice(0, 40);
        return `${nome || e.tagName.toLowerCase()} (${e.tagName.toLowerCase()})`;
      });
    },
    { sel: CONTROLLI, segno: SEGNO },
  );

  const testuali = await coloriTestuali(page);
  const problemi: ProblemaDiStato[] = [];
  const contrasto = (controllo: string, stato: ProblemaDiStato["stato"], testi: TestoVisto[]) => {
    for (const t of sottoSoglia(testi)) {
      problemi.push({ motivo: "contrasto", controllo, stato, dettaglio: `«${t.testo}» ${t.colore} su ${t.fondo}: ${t.rapporto}:1, serve ${t.soglia}:1` });
    }
  };

  try {
    for (const [i, controllo] of nomi.entries()) {
      const el = page.locator(`[${SEGNO}="${i}"]`);
      await aRiposo(page);
      const riposo = await aspettoDi(el);
      contrasto(controllo, "riposo", riposo.testi);
      const info = await el.evaluate((e) => ({ spento: e.matches(":disabled"), menu: e.tagName === "SELECT", voce: e.getAttribute("role") === "menuitem" }));

      const confronta = async (stato: ProblemaDiStato["stato"]) => {
        const ora = await aspettoDi(el);
        contrasto(controllo, stato, ora.testi);
        const testoCambia = !stessoColore(ora.aspetto.testo, riposo.aspetto.testo);
        const fondoUguale = ora.aspetto.fondo === riposo.aspetto.fondo && ora.aspetto.linee === riposo.aspetto.linee;
        const testuale = riposo.aspetto.nudo && (stato === "sopra" || stato === "premuto") && stessoColore(ora.aspetto.testo, testuali[stato]);
        if (testoCambia && fondoUguale && !testuale) {
          problemi.push({ motivo: "solo-testo", controllo, stato, dettaglio: `cambia solo il colore del testo (sfondo ${ora.aspetto.fondo})` });
        }
      };

      // Sopra
      const sopra = await el
        .hover({ timeout: 2_000 })
        .then(() => true)
        .catch(() => false);
      if (sopra) {
        await confronta("sopra");
        // Premuto (non sui menu nativi, che si aprirebbero): il tasto si lascia fuori, niente clic
        if (!info.menu) {
          await page.mouse.down();
          await confronta("premuto");
          await aRiposo(page);
        }
      }

      // A fuoco dalla tastiera: il fuoco sul controllo, poi Maiusc+Tab e Tab lo riportano lì
      if (!info.spento) {
        await aRiposo(page);
        await el.focus();
        // In un menu ci si muove con le frecce: Tab lo chiude
        for (const tasto of info.voce ? ["ArrowUp", "ArrowDown"] : ["Shift+Tab", "Tab"]) await page.keyboard.press(tasto);
        const aFuoco = await el.evaluate((e) => e === document.activeElement && e.matches(":focus-visible"));
        if (aFuoco) await confronta("fuoco");
      }
    }
  } finally {
    await aRiposo(page);
    await radice
      .first()
      .evaluate((root, segno) => {
        for (const e of [root, ...root.querySelectorAll(`[${segno}]`)]) e.removeAttribute(segno);
      }, SEGNO)
      .catch(() => {});
  }
  return problemi;
}
