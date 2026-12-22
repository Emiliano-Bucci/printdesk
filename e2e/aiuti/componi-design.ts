// Le parti della finestra da comporre confrontate con le tavole di design/proposte-ux/componi.
import type { Browser, Page } from "@playwright/test";
import { settle } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, type Box } from "./design";

const COLUMNS = ".win > div:nth-child(3)";
const CENTER = `${COLUMNS} > div:nth-child(2)`;

type Part = "bar" | "pill" | "strip" | "stripHead" | "stripFoot" | "stage" | "tools" | "footer" | "panel" | "tabs" | "fields" | "band";

export async function expectComposeParts(page: Page, browser: Browser, board: string, parts: Part[]) {
  const { png, boxes, lights } = await boardParts(browser, `componi/${board}`, {
    bar: ".bar",
    strip: `${COLUMNS} > div:nth-child(1)`,
    center: CENTER,
    tools: `${CENTER} > .tb`,
    sheet: `${CENTER} .sheet`,
    footer: `${CENTER} > div:last-child > span:first-child`,
    panel: ".insp",
    // La fascia c'è solo in fuori-area: nelle altre tavole la parte non si chiede
    ...(parts.includes("band") && { band: `${CENTER} > .band` }),
  });
  const { bar, strip, center, footer } = boxes;
  const clips: Record<Part, Box> = {
    bar,
    // La pillola e il resto della barra, senza il nome del documento
    pill: { ...bar, x: 380, width: bar.width - 380 },
    strip,
    stripHead: { ...strip, height: 40 },
    stripFoot: { ...strip, y: strip.y + strip.height - 60, height: 60 },
    // Senza la riga in fondo: lo zoom della tavola (89%) non è quello del suo foglio
    stage: { ...center, height: footer.y - center.y - 6 },
    tools: { ...center, height: 56 },
    footer: { ...center, y: footer.y - 4, width: 300, height: footer.height + 8 },
    panel: boxes.panel,
    tabs: { ...boxes.panel, height: 56 },
    // Dalle misure in giù, scontrino compreso: sopra ci sono la foto e il suo nome
    fields: { ...boxes.panel, y: boxes.panel.y + 126, height: boxes.panel.height - 126 },
    band: (boxes as Partial<Record<string, Box>>).band ?? boxes.panel,
  };
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // Sul tavolo, lontano dai controlli
  await page.mouse.move(150, 500);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, lights);
  await settle(page);
  for (const part of parts) await expectPartMatches(page, browser, png, clips[part], `componi-${board}-${part}`);
}
