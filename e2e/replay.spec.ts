// Replay della prova dal vivo sulla OfficeJet 3830 (vassoio vuoto): le
// risposte vere di stato, lavoro e capacità, registrate dalla parte Rust e
// salvate in e2e/replay/officejet, passate all'interfaccia così com'erano.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { cancelRun, chooseFiles, expect, goTo, makePdf, openApp, printButton, printTile, test, zoneWord } from "./fixtures";

const load = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`./replay/officejet/${name}.json`, import.meta.url), "utf8"));

const DATA = {
  caps: load("capabilities"),
  status: {
    idle: load("status-idle"),
    processing: load("status-processing"),
    stopped: load("status-stopped"),
    after: load("status-after"),
  },
  job: { processing: load("job-processing"), stopped: load("job-stopped"), canceled: load("job-canceled") },
};

/** I momenti della prova: a riposo, in stampa, ferma per la carta, dopo l'annullamento */
type Moment = "idle" | "printing" | "stopped" | "after";

interface ReplayWindow {
  __moment: Moment;
  __replayed: string[];
  __TAURI_INTERNALS__: { invoke: (cmd: string, args: unknown) => Promise<unknown> };
}

/** Da qui in poi stato, lavoro e capacità arrivano dalle risposte vere */
async function replay(page: Page) {
  await page.evaluate((data) => {
    const w = window as unknown as ReplayWindow;
    const mock = w.__TAURI_INTERNALS__.invoke;
    w.__moment = "idle";
    w.__replayed = [];
    const statusOf = { idle: "idle", printing: "processing", stopped: "stopped", after: "after" } as const;
    const jobOf = { idle: "processing", printing: "processing", stopped: "stopped", after: "canceled" } as const;
    w.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      if (cmd !== "printer_status") w.__replayed.push(cmd);
      switch (cmd) {
        case "printer_status":
          return { ...data.status[statusOf[w.__moment]], checkedAt: Date.now() };
        case "printer_capabilities":
          return data.caps;
        case "print_page":
          return 1;
        case "print_job_status":
          return data.job[jobOf[w.__moment]];
        case "cancel_print_job":
          w.__moment = "after";
          return null;
        default:
          return mock(cmd, args);
      }
    };
  }, DATA);
}

const moment = (page: Page, m: Moment) =>
  page.evaluate((v) => ((window as unknown as ReplayWindow).__moment = v), m);


test("vassoio vuoto a riposo (media-empty report), poi ferma (media-empty error)", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await replay(page);
  // "Aggiorna ora" è nei dettagli tecnici della pagina Stampante
  await goTo(page, "Stampante");
  await page.getByText("Dettagli tecnici").click();
  await page.getByRole("button", { name: "Aggiorna ora" }).click();

  await expect(zoneWord(page)).toHaveText("Serve carta");
  // La fascia della carta finita, con il suo testo, da ferma e da bloccata
  const band = page.locator("[data-band]");
  await expect(band.locator("[data-part=text]")).toHaveText("Metti fogli A4 nel vassoio.");

  await moment(page, "stopped");
  await page.getByRole("button", { name: "Aggiorna ora" }).click();
  await expect(band.locator("[data-part=title]")).toHaveText("Carta finita");
  await expect(band.locator("[data-part=text]")).toHaveText("Metti fogli A4 nel vassoio.");
  await expect(zoneWord(page)).toHaveText("Serve carta");
});

test("in stampa con il vassoio vuoto: pausa subito, poi annulla", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await replay(page);
  await printTile(page).click();
  await chooseFiles(page, { name: "prova.pdf", mimeType: "application/pdf", buffer: makePdf(1) });
  const print = printButton(page);
  await expect(print).toBeEnabled({ timeout: 15_000 });

  await moment(page, "printing");
  await print.click();
  // La stampante dice "processing" con media-empty solo come avviso: la pagina
  // non uscirà finché non c'è carta, quindi la pausa si mostra subito
  await expect(page.getByRole("heading", { name: "Carica la carta" })).toBeVisible({ timeout: 5_000 });
  await expect(zoneWord(page)).toHaveText("Serve carta");

  await moment(page, "stopped");
  await expect(page.getByRole("heading", { name: "Carica la carta" })).toBeVisible();
  // Nell'editor la barra è stretta: il punto della pausa si legge nel pannello
  await expect(page.getByRole("complementary", { name: "Pannello" }).getByText(/prova\.pdf · in pausa alla pagina 1 di 1/)).toBeVisible();

  await cancelRun(page).click();
  await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible();
  await expect(page.getByText("Non è uscito nessun foglio.")).toBeVisible();

  const replayed = await page.evaluate(() => (window as unknown as ReplayWindow).__replayed);
  expect(replayed.filter((c) => c === "print_page")).toHaveLength(1);
  expect(replayed.filter((c) => c === "cancel_print_job")).toHaveLength(1);
});
