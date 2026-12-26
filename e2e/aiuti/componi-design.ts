// Le parti della finestra da comporre confrontate con le tavole di design/proposte-ux/componi.
import type { Browser, Page } from "@playwright/test";
import { settle } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, type Box } from "./design";

// Dopo i semafori, la barra del titolo e quella del foglio
const COLUMNS = ".win > div:nth-child(4)";
const CENTER = `${COLUMNS} > div:nth-child(2)`;

type Part = "bar" | "nav" | "pill" | "strip" | "stripHead" | "stripFoot" | "stage" | "tools" | "footer" | "panel" | "tabs" | "fields" | "band" | "menu" | "dialogHead" | "dialogBody" | "dialogSide" | "dialogFoot";

export async function expectComposeParts(page: Page, browser: Browser, board: string, parts: Part[], { focused = false } = {}) {
  const { png, boxes, lights } = await boardParts(browser, `componi/${board}`, {
    bar: ".bar",
    strip: `${COLUMNS} > div:nth-child(1)`,
    center: CENTER,
    nav: ".nav2",
    sheet: `${CENTER} .sheet`,
    // Nella tavola aggiungi il menu è l'ultimo
    footer: `${CENTER} > div:nth-last-child(${board.startsWith("aggiungi") && parts.includes("menu") ? 2 : 1}) > span:first-child`,
    panel: ".insp",
    // La fascia c'è solo in fuori-area: nelle altre tavole la parte non si chiede
    ...(parts.includes("band") && { band: `${CENTER} > .band` }),
    ...(parts.includes("menu") && { menu: ".pop" }),
    ...(parts.includes("dialogFoot") && { dialog: ".dlg", dialogEnd: ".dlg > div:last-child" }),
  });
  const { bar, nav, strip, center, footer } = boxes;
  const some = boxes as Partial<Record<string, Box>>;
  const dialog = some.dialog ?? boxes.panel;
  const clips: Record<Part, Box> = {
    bar,
    nav,
    // La pillola e il resto della barra, senza il nome del documento
    pill: { ...bar, x: 380, width: bar.width - 380 },
    strip,
    stripHead: { ...strip, height: 40 },
    stripFoot: { ...strip, y: strip.y + strip.height - 60, height: 60 },
    // Senza la riga in fondo: lo zoom della tavola (89%) non è quello del suo foglio
    stage: { ...center, height: footer.y - center.y - 6 },
    // I comandi della barra del foglio, senza il nome del documento
    tools: { ...nav, width: 600 },
    footer: { ...center, y: footer.y - 4, width: 300, height: footer.height + 8 },
    panel: boxes.panel,
    tabs: { ...boxes.panel, height: 56 },
    // Dalle misure in giù, scontrino compreso: sopra ci sono la foto e il suo nome
    fields: { ...boxes.panel, y: boxes.panel.y + 126, height: boxes.panel.height - 126 },
    band: some.band ?? boxes.panel,
    menu: some.menu ?? boxes.panel,
    // La testata senza gli angoli tondi, dietro cui c'è il foglio
    dialogHead: { ...dialog, x: dialog.x + 16, width: 500, height: 72 },
    // Fra la testata e i pulsanti; solo la colonna di destra dove a sinistra c'è una pagina disegnata
    dialogBody: { ...dialog, x: dialog.x + 16, y: dialog.y + 72, width: dialog.width - 32, height: dialog.height - 72 - 67 },
    dialogSide: { ...dialog, x: dialog.x + 266, y: dialog.y + 72, width: dialog.width - 282, height: dialog.height - 72 - 67 },
    dialogFoot: { ...(some.dialogEnd ?? boxes.panel), x: (some.dialogEnd ?? boxes.panel).x + 16, width: (some.dialogEnd ?? boxes.panel).width - 32 },
  };
  // Il menu si guarda con la voce illuminata, che ha il fuoco; con `focused` c'è un campo a fuoco anche nella tavola
  if (!focused && !parts.includes("menu")) await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // Sul tavolo, lontano dai controlli
  await page.mouse.move(150, 500);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, lights);
  await settle(page);
  for (const part of parts) await expectPartMatches(page, browser, png, clips[part], `componi-${board}-${part}`);
}
