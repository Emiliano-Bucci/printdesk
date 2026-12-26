// Le schermate del cambio stampante confrontate con le tavole di design/proposte-ux/stampanti, in chiaro e in scuro.
import type { Browser, Page } from "@playwright/test";
import type { ScenarioName } from "../../src/e2e/scenarios";
import { DOCUMENTS } from "../../src/e2e/scenarios/archive";
import { expect, goTo, openApp, pill, pillPanel, pillWord, settle } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW, type Box } from "./design";
import { addPrinterDialog, CASA, changePrinter, MARTA, myPrinters, otherPrinter, printersMenu, printerStrip, remember, setFullscreen, STUDIO, type Saved } from "./stampanti";

/** Dalla cima della finestra fino al titolo «Recenti»: sotto, le tavole hanno documenti di esempio */
const TOP: Box = { x: 0, y: 0, width: WINDOW.width, height: 408 };
const ALL: Box = { x: 0, y: 0, ...WINDOW };

interface State {
  scenario: ScenarioName;
  saved: Saved[];
  /** Dalla Scrivania pronta fino allo stato della tavola */
  reach?: (page: Page) => Promise<void>;
  /** Cosa si confronta: un riquadro della finestra, o un elemento della tavola */
  parts: Record<string, Box | string>;
}

const STATES = {
  pillola: {
    scenario: "stampanti-tre",
    saved: [CASA, STUDIO, MARTA],
    reach: async (page) => {
      await pill(page).click();
      await expect(pillPanel(page)).toContainText("non trovata");
    },
    parts: { barra: ".bar", riquadro: ".pop" },
  },
  altra: {
    scenario: "stampanti-da-marta",
    saved: [MARTA, CASA, STUDIO],
    reach: async (page) => {
      await pill(page).click();
      await expect(pillPanel(page).getByText("non trovata")).toHaveCount(2);
    },
    parts: { barra: ".bar", riquadro: ".pop" },
  },
  aggiungi: {
    scenario: "stampanti-nuove",
    saved: [CASA],
    reach: async (page) => {
      await changePrinter(page).click();
      await printersMenu(page).getByRole("button", { name: "Aggiungi stampante" }).click();
      await expect(addPrinterDialog(page).getByRole("listitem")).toHaveCount(2);
      await addPrinterDialog(page).getByRole("textbox", { name: "Come la chiami?" }).fill("Da Marta");
    },
    parts: { finestra: ".dlg" },
  },
  pagina: {
    scenario: "stampanti-tre",
    saved: [CASA, STUDIO, MARTA],
    reach: async (page) => {
      await goTo(page, "Stampanti");
      await expect(myPrinters(page)).toContainText("non trovata");
    },
    parts: { finestra: ALL },
  },
  insieme: { scenario: "stampanti-tre", saved: [CASA, STUDIO, MARTA], parts: { sopra: TOP } },
  "insieme-cambia": {
    scenario: "stampanti-tre",
    saved: [CASA, STUDIO, MARTA],
    reach: async (page) => {
      await changePrinter(page).click();
      await expect(printersMenu(page)).toContainText("non trovata");
    },
    parts: { fascia: ".fascia", elenco: ".pop" },
  },
  "insieme-fuori": {
    scenario: "stampanti-fuori-envy",
    saved: [CASA],
    reach: async (page) => {
      await expect(otherPrinter(page)).toBeVisible({ timeout: 15_000 });
    },
    parts: { sopra: TOP },
  },
  "insieme-intero": {
    scenario: "stampanti-tre",
    saved: [CASA, STUDIO, MARTA],
    reach: (page) => setFullscreen(page, true),
    parts: { sopra: TOP },
  },
} satisfies Record<string, State>;

/** Apre l'app nello stato della tavola */
export async function openPrinterState(page: Page, slug: keyof typeof STATES) {
  const { scenario, saved, reach }: State = STATES[slug];
  await page.clock.setFixedTime(DOCUMENTS.now);
  await remember(page, ...saved);
  await openApp(page, { scenario, savedPrinter: false });
  await expect(pillWord(page)).toHaveText(slug === "insieme-fuori" ? "Non risponde" : "Pronta");
  if (slug !== "insieme-fuori") await expect(printerStrip(page)).toBeVisible();
  await reach?.(page);
}

export async function expectPrinterBoard(page: Page, browser: Browser, slug: keyof typeof STATES, dark: "" | "-scuro" = "") {
  const { parts }: State = STATES[slug];
  const selectors = Object.fromEntries(Object.entries(parts).filter((p): p is [string, string] => typeof p[1] === "string"));
  const board = await boardParts(browser, `stampanti/${slug}${dark}`, selectors);
  await openPrinterState(page, slug);
  // Il fuoco e il puntatore non sono nelle tavole, tranne il campo del nome
  if (slug !== "aggiungi") await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);
  for (const [name, part] of Object.entries(parts)) {
    await expectPartMatches(page, browser, board.png, typeof part === "string" ? board.boxes[name] : part, `stampanti-${slug}${dark}-${name}`);
  }
}
