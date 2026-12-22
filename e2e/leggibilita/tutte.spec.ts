// T22/AC2: ogni scenario di `SCENARIOS` sulla sua pagina d'arrivo (e le altre
// schermate di e2e/aiuti/tappe.ts), in chiaro e in scuro, supera
// `leggibilita` e `statiDeiControlli` di e2e/contrasto.ts. Una prova per
// schermata, aperta una volta: i due temi si cambiano da aperta.
//
// Per non rimisurare la stessa cosa, ogni posto di lavoro (`parallelIndex`)
// tiene quello che ha già misurato, anche attraverso il riavvio che Playwright
// fa dopo una prova rossa (un file per motore nella cartella dei risultati,
// svuotata a ogni giro):
// - un controllo della stessa forma, con lo stesso colore sullo stesso fondo e
//   nello stesso tema, ha gli stessi stati;
// - una schermata con la stessa firma (stili di tutto quello che si vede) non
//   si rimisura: la prova dice quale l'ha coperta.
// I problemi già trovati si riportano lo stesso, così una prova coperta da una
// rossa è rossa. Una schermata da cui è sparito un controllo non si salva, e
// una prova ripetuta misura tutto da capo.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page, TestInfo } from "@playwright/test";
import { CONTROLLI, leggibilita, statiDeiControlli } from "../contrasto";
import { installaForma } from "../aiuti/forma";
import { frenaClic, senzaClic } from "../aiuti/leggibilita";
import { NOME_TEMA, TEMI, type Tema } from "../aiuti/stati";
import { apriTappa, cambiaTema, TAPPE, type Tappa } from "../aiuti/tappe";
import { expect, test } from "../fixtures";

/** Un problema senza il nome del controllo: "motivo", "stato" e dettaglio */
type Esito = { motivo: string; stato: string; dettaglio: string };
interface Cache {
  controlli: Record<string, Esito[]>;
  /** `controlli`: quanti ne sono stati provati o erano già in cache */
  schermate: Record<string, { da: string; problemi: string[]; controlli: number }>;
}

// Il motore nel nome: chromium e webkit hanno la stessa cartella
const fileCache = (info: TestInfo) => join(info.project.outputDir, `tappe-misurate-${info.project.name}-${info.parallelIndex}.json`);
const leggiCache = (info: TestInfo): Cache =>
  info.retry === 0 && existsSync(fileCache(info)) ? (JSON.parse(readFileSync(fileCache(info), "utf8")) as Cache) : { controlli: {}, schermate: {} };
function salvaCache(info: TestInfo, cache: Cache) {
  mkdirSync(info.project.outputDir, { recursive: true });
  writeFileSync(fileCache(info), JSON.stringify(cache));
}

/** Gli stili di tutto quello che si vede sotto `radice`, senza i testi */
const firma = (radice: Locator) =>
  radice.evaluate((root) => {
    const fondi: string[] = [];
    for (let n = root.parentElement; n; n = n.parentElement) fondi.push(getComputedStyle(n).backgroundColor);
    const righe = new Set<string>();
    for (const e of [root, ...root.querySelectorAll("*")]) {
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      if (s.visibility === "hidden" || r.width === 0 || r.height === 0 || e.closest("svg")) continue;
      righe.add(
        [window.__forma(e), s.color, s.backgroundColor, s.borderColor, s.borderWidth, s.boxShadow, s.opacity, s.fontSize, s.fontWeight].join("§"),
      );
    }
    return [...fondi, ...[...righe].sort()].join("\n");
  });

/** Segna i controlli visibili e dice di ognuno nome e chiave: forma, colore e quello che ha sotto */
const elenca = (radice: Locator) =>
  radice.evaluate((root, sel) => {
    for (const e of document.querySelectorAll("[data-prova-controllo]")) e.removeAttribute("data-prova-controllo");
    return [root, ...root.querySelectorAll(sel)]
      .filter((e) => {
        if (!e.matches(sel)) return false;
        const r = e.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden" && !e.closest("[inert]");
      })
      .map((e, i) => {
        e.setAttribute("data-prova-controllo", String(i));
        const sotto: string[] = [];
        for (let n: Element | null = e; n; n = n.parentElement) {
          const s = getComputedStyle(n);
          sotto.push(`${s.backgroundColor}/${s.opacity}`);
        }
        const testo = (e.getAttribute("aria-label") ?? e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
        return {
          i,
          nome: `${testo || e.tagName.toLowerCase()} (${e.tagName.toLowerCase()})`,
          chiave: [window.__forma(e), getComputedStyle(e).color, getComputedStyle(e).fontSize, getComputedStyle(e).fontWeight, ...sotto].join("§"),
        };
      });
  }, CONTROLLI);

/** Il mouse arriva al controllo (anche a quelli che compaiono solo sotto il mouse) */
async function raggiungibile(page: Page, el: Locator) {
  await el.scrollIntoViewIfNeeded();
  const r = await el.boundingBox();
  if (!r) return false;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  const si = await el.evaluate((e, p) => e.contains(document.elementFromPoint(p.x, p.y)), { x: r.x + r.width / 2, y: r.y + r.height / 2 });
  await page.mouse.move(0, 0);
  return si;
}

/** Testi e stati dei controlli della schermata aperta, nel tema di adesso */
async function misura(page: Page, dove: Locator, tema: Tema, cache: Cache, conta: { provati: number; gia: number; coperti: string[] }) {
  const problemi = new Set<string>();
  for (const t of await leggibilita(page, dove)) {
    problemi.add(`testo | «${t.testo}» | ${t.colore} su ${t.fondo} = ${t.rapporto}:1, serve ${t.soglia}:1`);
  }
  await senzaClic(page, true);
  try {
    for (const c of await elenca(dove)) {
      const chiave = `${tema}§${c.chiave}`;
      let esiti = cache.controlli[chiave];
      if (esiti) conta.gia++;
      else {
        const el = page.locator(`[data-prova-controllo="${c.i}"]`);
        try {
          if ((await el.count()) === 0) throw new Error("sparito");
          // Coperto: non rappresenta la sua forma, ci prova un gemello che si raggiunge
          if (!(await raggiungibile(page, el))) {
            conta.coperti.push(c.nome);
            continue;
          }
          esiti = (await statiDeiControlli(page, el)).map((p) => ({ motivo: p.motivo, stato: p.stato, dettaglio: p.dettaglio }));
        } catch (errore) {
          problemi.add(`sparito | ${c.nome} | il controllo se n'è andato durante la misura (${String(errore).split("\n")[0]})`);
          continue;
        }
        cache.controlli[chiave] = esiti;
        conta.provati++;
      }
      for (const p of esiti) problemi.add(`${p.motivo} | ${c.nome} ${p.stato} | ${p.dettaglio}`);
    }
  } finally {
    await senzaClic(page, false);
  }
  return [...problemi];
}

const senzaMovimento = (page: Page) => page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });

async function apri(page: Page, tappa: Tappa, tema: Tema) {
  await page.emulateMedia({ colorScheme: tema });
  const dove = await apriTappa(page, tappa);
  await senzaMovimento(page);
  await installaForma(page);
  await frenaClic(page);
  return dove;
}

test.describe("leggibilità: ogni scenario in chiaro e in scuro", () => {
  for (const tappa of TAPPE) {
    test(tappa.nome, async ({ page, context }) => {
      test.setTimeout(120_000);
      // Un elemento sparito si segnala, non si aspetta fino alla fine della prova
      page.setDefaultTimeout(5_000);
      const cache = leggiCache(test.info());
      const conta = { provati: 0, gia: 0, coperti: [] as string[] };
      const problemi: string[] = [];
      let controlli = 0;
      let pagina = page;
      let dove = await apri(pagina, tappa, TEMI[0]);
      for (const tema of TEMI) {
        await cambiaTema(pagina, tema);
        // I controlli del tema di prima possono aver chiuso qualcosa: si riapre
        if (!(await tappa.attesa(pagina).first().isVisible())) {
          pagina = await context.newPage();
          pagina.setDefaultTimeout(5_000);
          dove = await apri(pagina, tappa, tema);
        }
        const chiave = `${tema}\n${await firma(dove)}`;
        let gia = cache.schermate[chiave];
        if (gia) test.info().annotations.push({ type: "coperta da", description: `${NOME_TEMA[tema]}: ${gia.da}` });
        else {
          const prima = conta.provati + conta.gia;
          const trovati = await misura(pagina, dove, tema, cache, conta);
          gia = { da: tappa.nome, problemi: trovati, controlli: conta.provati + conta.gia - prima };
          // Con un controllo sparito la misura è a metà: la prossima la rifà
          if (!trovati.some((p) => p.startsWith("sparito |"))) cache.schermate[chiave] = gia;
          salvaCache(test.info(), cache);
        }
        controlli += gia.controlli;
        problemi.push(...gia.problemi.map((p) => `${NOME_TEMA[tema]} | ${p}`));
      }
      test.info().annotations.push({
        type: "controlli",
        description: `${conta.provati} provati, ${conta.gia} già misurati, ${conta.coperti.length} coperti: ${conta.coperti.join(", ")}`,
      });
      if (!tappa.senzaControlli) {
        expect.soft(controlli, `controlli misurati in «${tappa.nome}»: senza, la prova non misura niente`).toBeGreaterThan(0);
      }
      expect(problemi, `problemi di leggibilità in «${tappa.nome}»`).toEqual([]);
    });
  }
});

// Il contrasto di un testo sbiadito si misura con l'opacità di tutta la catena
test("leggibilità: opacità e controlli spenti", async ({ page }) => {
  await page.goto("/?controlli");
  await expect(page.locator('[data-prova="controlli"]')).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => {
    const box = document.createElement("div");
    box.id = "prova-opacita";
    box.innerHTML = `
      <div style="background:#FFFFFF;color:#000000;font-size:14px">
        <div style="opacity:.3"><p>Sbiadito dal genitore</p></div>
        <div style="opacity:.5;background:#000000"><p style="color:#FFFFFF">Chiaro su nero sbiadito</p></div>
        <div style="opacity:0"><p>Invisibile</p></div>
        <button disabled style="color:#BBBBBB;background:#FFFFFF">Spento pieno</button>
        <div aria-disabled="true"><p style="color:#BBBBBB">Spento per aria</p></div>
        <div style="opacity:.5"><button disabled style="color:#BBBBBB;background:#FFFFFF">Spento sbiadito</button></div>
        <div aria-disabled="true" style="opacity:.5"><p style="color:#BBBBBB">Sbiadito per aria</p></div>
      </div>`;
    document.body.append(box);
  });
  const visti = (await leggibilita(page, page.locator("#prova-opacita"))).map((t) => t.testo);
  // Degli spenti si saltano solo quelli sbiaditi: a opacità piena si leggono
  expect(visti).toEqual(["Sbiadito dal genitore", "Chiaro su nero sbiadito", "Spento pieno", "Spento per aria"]);
});
