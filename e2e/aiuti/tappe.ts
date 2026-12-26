// Le tappe delle prove che passano per tutta l'app (e2e/transizioni.spec.ts,
// T41, ed e2e/leggibilita/tutte.spec.ts, T22): per ogni scenario di
// `SCENARIOS` le schermate a cui serve, a cominciare da quella d'arrivo (la
// Scrivania, o la Ricerca senza stampante salvata). La mappa è esaustiva: uno
// scenario nuovo senza le sue destinazioni non passa `tsc`. Una tappa per
// prova, così girano in parallelo.
import type { Locator, Page } from "@playwright/test";
import { SCENARIOS } from "../../src/e2e/scenarios";
import {
  choosePages,
  desk,
  docCard,
  docCards,
  docPanel,
  editorClose,
  expect,
  goTo,
  holdJobs,
  makePdf,
  makePng,
  openApp,
  openMoreOptions,
  openPrint,
  optionSwitch,
  pill,
  pillPanel,
  printButton,
  printTile,
  SCAN_NOW,
  scanButton,
  scanPanel,
  settle,
  zoneWord,
  type ScenarioName,
} from "../fixtures";
import { otherPrinter } from "./stampanti";
import { composePanel, documentsDialog, openCompose, openScan, pagesDialog, scanDialog, sheetStrip } from "./componi";
import { askDocument, askPages, cropPhoto, openAddMenu, photoOutside, scanSheet, turnPhoto, twoSheets } from "./componi-schermate";
import { copySheet, copySource, holdWhenScanned, makeCopies, moreCopies, openCopySheet } from "./fotocopia";
import { addressField, connect, noAnswer, searchTitle, writeAddress } from "./ricerca";
import { printHeldAtSheet, printRejectedAtSheet } from "./scrivania";
import { EDGES, openCrop } from "./ritaglio";
import { cancelRun, runTitle, testQuestion, turnTitle } from "./stampa";
import { findAgain, maintenanceButton, maintenanceRow, openPrinterPage, printerList, technicalRow } from "./stampante";

export interface Destinazione {
  schermata: string;
  apri: (page: Page, scenario: ScenarioName) => Promise<void>;
  /** Il contenuto che dice che la schermata c'è */
  attesa: (page: Page) => Locator;
  /** Cosa si misura (un foglio o un riquadro aperto); senza, tutta l'app */
  radice?: (page: Page) => Locator;
  /** I controlli visibili che il mouse non raggiunge, e va bene così */
  coperti?: RegExp;
}

/** Gli scenari che si leggono con lo stato salvato di quando la stampante rispondeva */
const STATO_DI_PRIMA: Partial<Record<ScenarioName, ScenarioName>> = {
  "non-risponde": "pronta",
  "non-risponde-documenti": "pronta",
  "nuovo-indirizzo": "pronta",
  "nuovo-indirizzo-documenti": "pronta",
  "stampa-bloccata": "pronta",
  "stampante-non-risponde": "stampante-colore-basso",
};

const opzioni = (scenario: ScenarioName) => ({ scenario, ...(STATO_DI_PRIMA[scenario] && { savedStatus: STATO_DI_PRIMA[scenario] }) });

const ora = (page: Page, scenario: ScenarioName) =>
  page.clock.setFixedTime((SCENARIOS[scenario] as { now?: number }).now ?? SCAN_NOW);

async function sullaScrivania(page: Page, scenario: ScenarioName) {
  await ora(page, scenario);
  await openApp(page, opzioni(scenario));
  await expect(zoneWord(page)).not.toHaveText("Un attimo", { timeout: 10_000 });
  // La domanda arriva dopo la ricerca, al posto di «Non risponde»: prima la schermata non è ferma
  if (scenario.startsWith("nuovo-indirizzo")) await expect(page.getByRole("alert", { name: "Nuovo indirizzo" })).toBeVisible({ timeout: 10_000 });
}

const arrivo: Destinazione = { schermata: "arrivo", apri: sullaScrivania, attesa: (p) => desk(p).and(p.getByRole("main")) };

const ricerca: Destinazione = {
  schermata: "arrivo",
  apri: async (page, scenario) => {
    await ora(page, scenario);
    await openApp(page, { scenario, savedPrinter: false });
  },
  attesa: (p) => p.getByRole("heading", { name: /trovat/i }),
};

const pdf = (pages = 3) => ({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(pages) });
const foto = () => ({ name: "mare.png", mimeType: "image/png", buffer: makePng(1500, 1000) });

async function inEditor(page: Page, scenario: ScenarioName, file = pdf()) {
  await ora(page, scenario);
  await openPrint(page, { ...opzioni(scenario), file });
  await expect(anteprima(page)).toBeVisible({ timeout: 10_000 });
}
const anteprima = (page: Page) => page.getByRole("main").getByRole("img", { name: /sul foglio/ }).first();

/** L'editor con un PDF (o una foto), poi i passi di `poi` */
const editor = (schermata: string, attesa: Destinazione["attesa"], poi?: (page: Page) => Promise<unknown>, file = pdf): Destinazione => ({
  schermata,
  apri: async (page, scenario) => {
    await inEditor(page, scenario, file());
    await poi?.(page);
  },
  attesa,
});
const editorStampa = editor("editor", anteprima);
const editorFoto = editor("editor, una foto", anteprima, undefined, foto);

const bottone = (name: string) => (page: Page) => page.getByRole("button", { name, exact: true });

async function girafogli(page: Page) {
  await optionSwitch(page, "Fronte e retro").click();
  await bottone("Stampa il foglio di prova")(page).click();
  await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
}

/** La pagina Documenti con la prima scheda scelta */
const documenti: Destinazione = {
  schermata: "documenti",
  apri: async (page, scenario) => {
    await sullaScrivania(page, scenario);
    await goTo(page, "Documenti");
    await docCards(page).first().getByRole("button").first().click();
  },
  attesa: (p) => docPanel(p).getByRole("button").first(),
};

/** La scelta «Tienile per» usata, con quello che succede */
const tienilePer = (schermata: string, attesa: Destinazione["attesa"], scegli = true): Destinazione => ({
  schermata,
  apri: async (page, scenario) => {
    await documenti.apri(page, scenario);
    if (scegli) await page.getByRole("main").getByLabel("Tienile per").selectOption({ label: "30 giorni" });
  },
  attesa,
});

const inStampante = async (page: Page, scenario: ScenarioName) => {
  await ora(page, scenario);
  await openPrinterPage(page, scenario, { savedStatus: STATO_DI_PRIMA[scenario] });
};
const stampante: Destinazione = {
  schermata: "stampante",
  apri: inStampante,
  attesa: (p) => printerList(p, "Manutenzione").or(findAgain(p)),
};

/** «Pulisci le testine» confermato, con l'avanzamento o l'errore nella riga */
const pulizia = (testo: RegExp): Destinazione => ({
  schermata: "pulizia mandata",
  apri: async (page, scenario) => {
    await inStampante(page, scenario);
    await maintenanceButton(page, "Pulisci").click();
    await maintenanceRow(page, "Pulisci le testine").getByRole("button", { name: "Pulisci le testine", exact: true }).click();
  },
  attesa: (p) => printerList(p, "Manutenzione").getByText(testo).first(),
});

const scansione: Destinazione = {
  schermata: "scansione",
  apri: async (page, scenario) => {
    await sullaScrivania(page, scenario);
    await goTo(page, "Scansione");
  },
  attesa: scanPanel,
};

const scansioneInCorso: Destinazione = {
  schermata: "scansione in corso",
  apri: async (page, scenario) => {
    await scansione.apri(page, scenario);
    await scanButton(page).click();
  },
  attesa: bottone("Ferma la scansione"),
};

/** Il foglio Fotocopia; con `alimentatore` la sorgente è quella */
const fotocopia = (schermata: string, alimentatore = false): Destinazione => ({
  schermata,
  apri: async (page, scenario) => {
    await openCopySheet(page, scenario);
    if (alimentatore) await copySource(page, "Dall'alimentatore").click();
  },
  attesa: makeCopies,
  radice: copySheet,
});

async function copiaInCorso(page: Page, scenario: ScenarioName) {
  await openCopySheet(page, scenario);
  await moreCopies(page).click();
  await holdWhenScanned(page);
  await makeCopies(page).click();
  await expect(copySheet(page).getByText("Copia 1 di 2", { exact: true })).toBeVisible({ timeout: 15_000 });
}

/** Il riquadro della pillola, da sopra la schermata a cui porta `prima` */
const riquadro = (schermata: string, prima: Destinazione["apri"], attesa: Destinazione["attesa"] = pillPanel): Destinazione => ({
  schermata,
  apri: async (page, scenario) => {
    await prima(page, scenario);
    await pill(page).click();
  },
  attesa,
  radice: pillPanel,
});

const riquadroSolo = riquadro("riquadro della pillola", sullaScrivania);

/** Il foglio da comporre, poi i passi di `poi` */
const componi = (schermata: string, poi: (page: Page) => Promise<unknown>, attesa: Destinazione["attesa"] = composePanel, radice?: Destinazione["radice"]): Destinazione => ({
  schermata,
  apri: async (page, scenario) => {
    await ora(page, scenario);
    await openCompose(page, opzioni(scenario));
    await poi(page);
  },
  attesa,
  radice,
});
const COMPONI = [
  componi("foglio da comporre, vuoto", async () => {}),
  componi("foglio da comporre, menu Aggiungi", openAddMenu, (p) => p.getByRole("menu"), (p) => p.getByRole("menu")),
  componi("foglio da comporre, elemento girato", turnPhoto),
  componi("foglio da comporre, ritaglio", (p) => cropPhoto(p)),
  componi("foglio da comporre, elemento ritagliato", (p) => cropPhoto(p, true)),
  componi("foglio da comporre, elemento fuori area", photoOutside),
  // Solo la colonna dei fogli: provando le foto la scheda del pannello cambia
  componi("foglio da comporre, due fogli", (p) => twoSheets(p), sheetStrip, sheetStrip),
  componi("foglio da comporre, scelta delle pagine", askPages, pagesDialog, pagesDialog),
  componi("foglio da comporre, scansione", openScan, scanDialog, scanDialog),
  componi("foglio da comporre, scansione arrivata", scanSheet, scanDialog, scanDialog),
];

const PRONTA: Destinazione[] = [
  arrivo,
  riquadroSolo,
  riquadro(
    "riquadro durante una stampa",
    async (page, scenario) => {
      await sullaScrivania(page, scenario);
      await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
      await editorClose(page).click();
      await expect(printTile(page)).toBeVisible();
    },
    (p) => pillPanel(p).getByRole("button", { name: "Apri", exact: true }),
  ),
  {
    schermata: "documenti al primo uso",
    apri: async (page, scenario) => {
      await sullaScrivania(page, scenario);
      await goTo(page, "Documenti");
    },
    attesa: (p) => p.getByText("Qui finisce tutto quello che fai con PrintDesk", { exact: true }),
  },
  stampante,
  {
    schermata: "stampa da riprendere",
    apri: async (page, scenario) => {
      await sullaScrivania(page, scenario);
      await printRejectedAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
    },
    attesa: (p) => p.getByRole("button", { name: "Lascia stare" }),
  },
  editorStampa,
  editorFoto,
  editor("editor, carta e pagine aperte", (p) => p.getByRole("textbox", { name: "Quali pagine" }), async (p) => {
    await openMoreOptions(p);
    await choosePages(p, "1-2");
  }),
  editor("editor, scheda Salva", (p) => p.getByRole("tabpanel", { name: "Salva" }), (p) => p.getByRole("tab", { name: "Salva", exact: true }).click()),
  editor("editor, scheda Condividi", (p) => p.getByRole("tabpanel", { name: "Condividi" }), (p) =>
    p.getByRole("tab", { name: "Condividi", exact: true }).click(),
  ),
  editor(
    "editor, ritaglio",
    (p) => p.getByText(EDGES),
    openCrop,
    foto,
  ),
  editor("stampa in corso", cancelRun, async (p) => {
    await holdJobs(p, true);
    await printButton(p).click();
  }),
  editor("stampa finita", (p) => runTitle(p, "Stampa finita"), (p) => printButton(p).click()),
  editor("gira i fogli", turnTitle, girafogli),
  editor("foglio di prova", (p) => testQuestion(p, /^Dietro all'1/), async (p) => {
    await girafogli(p);
    await bottone("Ho rimesso i fogli, stampa i retro")(p).click();
  }),
  scansione,
  {
    schermata: "scansione fatta",
    apri: async (page, scenario) => {
      await scansione.apri(page, scenario);
      await scanButton(page).click();
    },
    // Acceso: durante la scansione il tasto c'è già, ma spento
    attesa: (p) => bottone("Un'altra pagina")(p).and(p.locator(":enabled")),
  },
  fotocopia("fotocopia"),
  { schermata: "fotocopia in corso", apri: copiaInCorso, attesa: (p) => p.getByRole("button", { name: "Annulla la copia" }), radice: copySheet },
  {
    schermata: "fotocopia finita",
    apri: async (page, scenario) => {
      await copiaInCorso(page, scenario);
      await holdJobs(page, false);
    },
    attesa: (p) => copySheet(p).getByText("Sono uscite 2 copie", { exact: true }),
    radice: copySheet,
  },
  ...COMPONI,
];

const ALIMENTATORE = [arrivo, fotocopia("fotocopia dall'alimentatore", true)];
const CARTUCCE = [arrivo, stampante];
const DOCUMENTI = [arrivo, documenti];
/** L'avviso dell'altra stampante arriva dopo la ricerca, e porta via «Riprova ora» */
const UN_ALTRA: Destinazione[] = [{ ...arrivo, attesa: otherPrinter }, documenti];
const STAMPANTE = [arrivo, stampante];

const DESTINAZIONI: Record<ScenarioName, Destinazione[]> = {
  pronta: PRONTA,
  "carta-finita": [arrivo, editorStampa],
  "coperchio-aperto": [arrivo],
  "carta-inceppata": [arrivo],
  "inchiostro-basso": CARTUCCE,
  "cartuccia-mancante": CARTUCCE,
  "cartuccia-vuota": CARTUCCE,
  "in-stampa": [arrivo, riquadroSolo],
  "risparmio-energetico": [arrivo],
  "risparmio-da-leggere": [arrivo],
  "carta-finita-in-stampa": [arrivo],
  "non-risponde": [arrivo],
  "stampa-bloccata": [arrivo],
  "nuovo-indirizzo": [arrivo],
  "nessuna-stampante": [ricerca],
  "stampa-rifiutata": [arrivo, editor("stampa non riuscita", (p) => runTitle(p, "Stampa non riuscita"), (p) => printButton(p).click())],
  "margini-diversi": [arrivo],
  "foto-senza-bordi": [arrivo, editorFoto],
  "senza-bordi-busta": [arrivo, editorFoto],
  "senza-bordi-nessuna-carta": [arrivo, editorFoto],
  "senza-bordi-senza-risposta": [arrivo, editorFoto],
  "senza-10x15": [arrivo, editorFoto],
  "alimentatore-vuoto": [...ALIMENTATORE, scansione],
  "alimentatore-inceppato": [...ALIMENTATORE, scansione],
  "scansione-pagine-lente": [arrivo, scansione, scansioneInCorso],
  "alimentatore-40-fogli": [arrivo, scansione],
  archivio: [...DOCUMENTI, componi("foglio da comporre, scelta del documento", askDocument, documentsDialog, documentsDialog)],
  documenti: [
    ...DOCUMENTI,
    {
      schermata: "spostare nel Cestino",
      apri: async (page, scenario) => {
        await documenti.apri(page, scenario);
        await docCard(page, "Bolletta luce").click();
        await docPanel(page).getByRole("button", { name: "Elimina", exact: true }).click();
      },
      attesa: (p) => p.getByRole("alertdialog"),
      radice: (p) => p.getByRole("alertdialog"),
    },
  ],
  "documenti-stampe": DOCUMENTI,
  "documenti-spazio": DOCUMENTI,
  "documenti-spazio-pulizia-errore": [arrivo, tienilePer("pulizia non riuscita", (p) => p.getByText(/^Non ho tolto le stampe vecchie/))],
  "documenti-spazio-pulizia-ferma": [
    arrivo,
    tienilePer("pulizia in sospeso", (p) => p.getByRole("main").getByLabel("Tienile per").and(p.locator(":disabled"))),
  ],
  // Qui l'errore non ha un messaggio: la riga dello spazio non c'è
  "documenti-spazio-spazio-errore": [arrivo, tienilePer("senza la riga dello spazio", (p) => p.getByRole("main").getByLabel("Tienile per"), false)],
  "scrivania-stampa-una-copia": DOCUMENTI,
  "stampante-dettagli": [
    ...STAMPANTE,
    {
      schermata: "dettagli tecnici aperti",
      apri: async (page, scenario) => {
        await inStampante(page, scenario);
        await technicalRow(page).click();
      },
      attesa: (p) => technicalRow(p).and(p.locator("[aria-expanded=true]")),
    },
    {
      schermata: "conferma della pulizia",
      apri: async (page, scenario) => {
        await inStampante(page, scenario);
        await maintenanceButton(page, "Pulisci").click();
      },
      attesa: (p) => maintenanceRow(p, "Pulisci le testine").getByRole("button", { name: "Annulla", exact: true }),
    },
  ],
  "pulizia-in-corso": [arrivo, pulizia(/^In corso/)],
  "pulizia-rifiutata": [arrivo, pulizia(/ha rifiutato/)],
  "stampante-occupata": [arrivo, pulizia(/La stampante è occupata/)],
  "pulizia-senza-risposta": [arrivo, pulizia(/non ha risposto/)],
  "dettagli-in-parte": STAMPANTE,
  "dettagli-non-disponibili": STAMPANTE,
  "documenti-stampe-24": DOCUMENTI,
  "non-risponde-documenti": DOCUMENTI,
  "inchiostro-basso-documenti": DOCUMENTI,
  "nuovo-indirizzo-documenti": DOCUMENTI,
  "stampanti-tre": DOCUMENTI,
  "stampanti-fuori": UN_ALTRA,
  "stampanti-studio": PRONTA,
  "stampanti-envy": PRONTA,
  "stampanti-nuove": DOCUMENTI,
  "stampanti-fuori-envy": UN_ALTRA,
  "stampanti-da-marta": DOCUMENTI,
  "cp-ricerca-due": [
    ricerca,
    {
      schermata: "indirizzo a mano",
      apri: async (page, scenario) => {
        await ricerca.apri(page, scenario);
        await expect(searchTitle(page, "Ho trovato 2 stampanti")).toBeVisible();
        await writeAddress(page).click();
      },
      attesa: addressField,
    },
  ],
  "ricerca-quattro": [ricerca],
  "cp-ricerca-nessuna": [
    ricerca,
    {
      schermata: "indirizzo che non risponde",
      apri: async (page, scenario) => {
        await ricerca.apri(page, scenario);
        await addressField(page).fill("192.168.1.20");
        await connect(page).click();
      },
      attesa: (p) => p.getByText(noAnswer("192.168.1.20"), { exact: true }),
    },
  ],
  "alimentatore-al-lavoro": ALIMENTATORE,
  "alimentatore-foglio-inceppato": ALIMENTATORE,
  "alimentatore-foglio-non-preso": ALIMENTATORE,
  "alimentatore-piu-fogli": ALIMENTATORE,
  "alimentatore-sportello-aperto": ALIMENTATORE,
  "senza-alimentatore": [arrivo, fotocopia("fotocopia senza alimentatore")],
  "scanner-assente": [arrivo, scansione],
  "stampante-colore-basso": STAMPANTE,
  "stampante-a-riposo": STAMPANTE,
  "stampante-non-risponde": STAMPANTE,
};

export interface Tappa extends Destinazione {
  /** "<scenario> — <schermata>" */
  nome: string;
  scenario: ScenarioName;
}

export const TAPPE: Tappa[] = (Object.keys(SCENARIOS) as ScenarioName[]).flatMap((scenario) =>
  DESTINAZIONI[scenario].map((d) => ({ ...d, scenario, nome: `${scenario} — ${d.schermata}` })),
);

/** Apre la tappa, aspetta il suo contenuto e che sia ferma; restituisce la radice da misurare */
export async function apriTappa(page: Page, tappa: Tappa): Promise<Locator> {
  await tappa.apri(page, tappa.scenario);
  await expect(tappa.attesa(page).first(), `il contenuto di «${tappa.nome}»`).toBeVisible({ timeout: 15_000 });
  // Il mouse via dall'ultimo tasto premuto: quello che si legge è a riposo
  await page.mouse.move(0, 0);
  await settle(page);
  return tappa.radice?.(page) ?? page.locator("#root");
}

/** Cambia il tema del Mac ad app aperta e aspetta che la pagina l'abbia preso */
export async function cambiaTema(page: Page, tema: "light" | "dark") {
  await page.emulateMedia({ colorScheme: tema });
  await expect(page.locator("html")).toHaveAttribute("data-theme", tema);
  await settle(page);
}
