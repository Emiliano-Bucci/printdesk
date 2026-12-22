// Il movimento di riquadri, righe apribili e finestre (T40, lib/motion.ts e
// components/Reveal.tsx). Solo qui le animazioni si vedono (`motion: true`):
// nelle altre prove si saltano. Durano circa 0,2 s, quindi non si guardano da
// fuori: un registratore nella pagina segna l'elemento a ogni fotogramma.
import type { Page } from "@playwright/test";
import { copySheet } from "./aiuti/fotocopia";
import { addressField, searchTitle, writeAddress } from "./aiuti/ricerca";
import { maintenanceButton, printerList, technicalRow } from "./aiuti/stampante";
import { copyTile, docCard, docPanel, expect, goTo, openApp, pill, pillPanel, test, zoneWord } from "./fixtures";

// Ogni prova passa da più pagine e aspetta movimenti veri: a macchina carica serve più tempo
test.describe.configure({ timeout: 90_000 });

/** L'elemento in un fotogramma, o null se non è nel DOM */
interface Frame {
  opacity: number;
  height: number;
  /** Quanto è alta la riga che lo contiene: aprendosi non deve saltare */
  row: number;
  /** `inert`: per l'utente non c'è più */
  gone: boolean;
  /** Ha ancora stili del movimento */
  moving: boolean;
}

interface Recorder {
  __frames: (Frame | null)[];
  __stop: () => void;
}

const PILL_PANEL = '[role="dialog"][aria-label="Stato della stampante"]';
const CONFIRM = '[role="group"][aria-label^="Conferma"]';
const TECHNICAL = "li:has(> button[aria-expanded]) + li:not(:has(> button))";
const VEIL = "div:has(> [role=dialog][aria-modal=true])";
const QUESTION = "[role=alertdialog]";
const TOAST = 'div[role=status]:has(> svg + span + button)';

/** Segna l'elemento a ogni fotogramma, dall'azione a quando è fermo da un po': al suo posto, o tolto (`end`) */
async function record(page: Page, selector: string, end: "aperto" | "tolto", act: () => Promise<unknown>): Promise<(Frame | null)[]> {
  await page.evaluate((selector) => {
    const w = window as unknown as Recorder;
    w.__frames = [];
    let on = true;
    w.__stop = () => (on = false);
    const frame = () => {
      if (!on) return;
      const el = document.querySelector<HTMLElement>(selector);
      w.__frames.push(
        el && {
          opacity: Number(getComputedStyle(el).opacity),
          height: el.getBoundingClientRect().height,
          row: el.closest("li")?.getBoundingClientRect().height ?? 0,
          gone: el.inert && el.getAttribute("aria-hidden") === "true",
          moving: ["opacity", "transform", "height", "overflow"].some((p) => el.style.getPropertyValue(p) !== ""),
        },
      );
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, selector);
  await act();
  // Fermo: gli ultimi dieci fotogrammi sono uguali
  await page.waitForFunction((end) => {
    const last = (window as unknown as Recorder).__frames.slice(-10);
    const still = last.length === 10 && new Set(last.map((f) => JSON.stringify(f))).size === 1;
    return still && (end === "tolto" ? last[0] === null : last[0] !== null && !last[0].moving);
  }, end);
  return page.evaluate(() => {
    const w = window as unknown as Recorder;
    w.__stop();
    return w.__frames;
  });
}

const present = (frames: (Frame | null)[]) => frames.filter((f) => f !== null);
const sorted = (values: number[], up: boolean) => values.every((v, i) => i === 0 || (up ? v >= values[i - 1] - 0.001 : v <= values[i - 1] + 0.001));

interface Piece {
  name: string;
  selector: string;
  open: (page: Page) => Promise<unknown>;
  close: (page: Page) => Promise<unknown>;
  /** Si apre in altezza, oltre a sfumare */
  unfolds?: boolean;
}

const PIECES: { where: (page: Page) => Promise<void>; pieces: Piece[] }[] = [
  {
    where: async (page) => {
      await openApp(page, { motion: true });
      await expect(zoneWord(page)).toHaveText("Pronta");
    },
    pieces: [
      { name: "riquadro della pillola", selector: PILL_PANEL, open: (p) => pill(p).click(), close: (p) => p.keyboard.press("Escape") },
      { name: "Fotocopia", selector: VEIL, open: (p) => copyTile(p).click(), close: (p) => copySheet(p).getByRole("button", { name: "Annulla", exact: true }).click() },
    ],
  },
  {
    where: async (page) => {
      await openApp(page, { motion: true });
      await expect(zoneWord(page)).toHaveText("Pronta");
      await goTo(page, "Stampante");
      await expect(maintenanceButton(page, "Pulisci")).not.toHaveAttribute("aria-disabled");
    },
    pieces: [
      { name: "conferma della pulizia", selector: CONFIRM, unfolds: true, open: (p) => maintenanceButton(p, "Pulisci").click(), close: (p) => p.keyboard.press("Escape") },
      { name: "dettagli tecnici", selector: TECHNICAL, unfolds: true, open: (p) => technicalRow(p).click(), close: (p) => technicalRow(p).click() },
    ],
  },
  {
    where: async (page) => {
      await openApp(page, { scenario: "documenti", motion: true });
      await goTo(page, "Documenti");
      await docCard(page, "Bolletta gas").click();
    },
    pieces: [
      {
        name: "domanda sul Cestino",
        selector: QUESTION,
        open: (p) => docPanel(p).getByRole("button", { name: "Elimina", exact: true }).click(),
        close: (p) => p.keyboard.press("Escape"),
      },
    ],
  },
];

test("animazioni: entrata e uscita", async ({ page }) => {
  for (const { where, pieces } of PIECES) {
    await where(page);
    for (const { name, selector, open, close, unfolds } of pieces) {
      await test.step(name, async () => {
        const entering = present(await record(page, selector, "aperto", () => open(page)));
        const shades = entering.map((f) => f.opacity);
        expect(shades.some((o) => o < 1), "entra sfumando").toBe(true);
        expect(sorted(shades, true), `senza rimbalzi: ${shades}`).toBe(true);
        expect(entering.some((f) => f.gone), "mentre entra si può già usare").toBe(false);
        expect(entering.at(-1), "fermo non ha stili suoi").toMatchObject({ opacity: 1, moving: false });

        const frames = await record(page, selector, "tolto", () => close(page));
        expect(frames.at(-1), "a uscita finita non c'è più").toBeNull();
        const leaving = present(frames).filter((f) => f.gone);
        expect(leaving.length, "resta nel DOM mentre esce").toBeGreaterThan(1);
        expect(sorted(leaving.map((f) => f.opacity), false), `${leaving.map((f) => f.opacity)}`).toBe(true);
        expect(present(frames).filter((f) => f.opacity < 1).every((f) => f.gone), "mentre esce è inerte").toBe(true);

        if (unfolds) {
          expect(sorted(entering.map((f) => f.row), true), `la riga cresce e basta: ${entering.map((f) => f.row)}`).toBe(true);
          expect(sorted(present(frames).map((f) => f.row), false), `la riga cala e basta: ${present(frames).map((f) => f.row)}`).toBe(true);
          expect(leaving.at(-1)!.height).toBeLessThan(entering.at(-1)!.height / 2);
        }
      });
    }
  }

  // Con il sì il pannello del documento sparisce, ma la domanda finisce di uscire e arriva l'avviso
  await docPanel(page).getByRole("button", { name: "Elimina", exact: true }).click();
  const toast = present(await record(page, TOAST, "aperto", () => page.getByRole("button", { name: "Sposta nel Cestino" }).click()));
  expect(toast.some((f) => f.opacity < 1)).toBe(true);
  await expect(page.locator(QUESTION)).toHaveCount(0);
  const undone = await record(page, TOAST, "tolto", () => page.getByRole("status").getByRole("button", { name: "Annulla" }).click());
  expect(present(undone).some((f) => f.gone)).toBe(true);
  expect(undone.at(-1)).toBeNull();
  await expect(docCard(page, "Bolletta gas")).toBeVisible();
});

test("animazioni: meno movimento", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const { where, pieces } of PIECES) {
    await where(page);
    for (const { name, selector, open, close } of pieces) {
      await test.step(name, async () => {
        const entering = present(await record(page, selector, "aperto", () => open(page)));
        expect(entering.length).toBeGreaterThan(0);
        expect(entering.filter((f) => f.opacity !== 1 || f.moving), "già al suo posto").toEqual([]);
        const frames = await record(page, selector, "tolto", () => close(page));
        expect(frames.at(-1)).toBeNull();
        expect(present(frames).filter((f) => f.gone || f.moving), "sparisce subito").toEqual([]);
      });
    }
  }

  await test.step("acceso e spento ad app aperta", async () => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const { where, pieces } = PIECES[0];
    await where(page);
    const { selector, open, close } = pieces[0];
    expect(present(await record(page, selector, "aperto", () => open(page))).some((f) => f.moving), "prima si muove").toBe(true);

    // Con il riquadro già aperto: la chiusura e l'apertura dopo sono immediate
    await page.emulateMedia({ reducedMotion: "reduce" });
    const closing = await record(page, selector, "tolto", () => close(page));
    expect(closing.at(-1)).toBeNull();
    expect(present(closing).filter((f) => f.gone || f.moving)).toEqual([]);
    const opening = present(await record(page, selector, "aperto", () => open(page)));
    expect(opening.length).toBeGreaterThan(0);
    expect(opening.filter((f) => f.opacity !== 1 || f.moving)).toEqual([]);

    // Spento di nuovo, il riquadro aperto senza movimento esce sfumando
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const last = await record(page, selector, "tolto", () => close(page));
    expect(last.at(-1)).toBeNull();
    expect(present(last).some((f) => f.gone && f.opacity < 1)).toBe(true);
  });
});

/** Un gesto a movimento appena cominciato: nella pagina, due fotogrammi dopo il primo */
const during = (page: Page, first: string, then: string) =>
  page.evaluate(
    async ([first, then]) => {
      const act = (what: string) => {
        if (what === "Escape") (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        else if (what === "fuori") document.querySelector("main")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        else document.querySelector<HTMLElement>(what)!.click();
      };
      const frames = (n: number) =>
        new Promise<void>((done) => {
          const next = () => (n-- > 0 ? requestAnimationFrame(next) : done());
          next();
        });
      act(first);
      await frames(2);
      act(then);
      await frames(1);
    },
    [first, then] as const,
  );

test("animazioni: tastiera e fuoco", async ({ page }) => {
  // Un campo che prende il fuoco mentre il suo pezzo si apre sotto il bordo:
  // con la finestra più bassa e quattro stampanti, a movimento finito si vede
  await page.setViewportSize({ width: 960, height: 640 });
  await openApp(page, { scenario: "ricerca-quattro", savedPrinter: false, motion: true });
  await expect(searchTitle(page, "Ho trovato 4 stampanti")).toBeVisible();
  await writeAddress(page).click();
  await expect(addressField(page)).toBeFocused();
  await page.waitForTimeout(500);
  await expect(addressField(page)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1120, height: 720 });

  await openApp(page, { motion: true });
  await expect(zoneWord(page)).toHaveText("Pronta");
  const PILL = 'button[aria-label^="Stato della stampante"]';

  // Chiuso mentre entra: con Esc e con un clic fuori, il fuoco torna alla pillola
  for (const how of ["Escape", "fuori"]) {
    await during(page, PILL, how);
    await expect(pill(page)).toHaveAttribute("aria-expanded", "false");
    await expect(pill(page)).toBeFocused();
    await expect(page.locator(PILL_PANEL)).toHaveCount(0);
  }

  // Riaperto mentre esce: resta, intero e vivo
  await pill(page).click();
  await expect(pillPanel(page)).toHaveCSS("opacity", "1");
  await during(page, PILL, PILL);
  await expect(pill(page)).toHaveAttribute("aria-expanded", "true");
  await expect(pillPanel(page)).toHaveCSS("opacity", "1");
  await page.waitForTimeout(500);
  await expect(pillPanel(page)).toBeVisible();
  await expect(page.locator(PILL_PANEL)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(PILL_PANEL)).toHaveCount(0);
  await expect(pill(page)).toBeFocused();

  // La finestra: Esc mentre entra, e un secondo Esc mentre esce non fa altro
  const COPY = '[data-opener="fotocopia"]';
  await during(page, COPY, "Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator(VEIL)).toHaveCount(0);
  await expect(copyTile(page)).toBeFocused();

  // Riaperta mentre esce: riparte da capo, con il fuoco dentro, e Tab ci gira
  await copyTile(page).click();
  await copySheet(page).getByRole("button", { name: "Una copia in più" }).click();
  await expect(copySheet(page).getByRole("button", { name: "Fai 2 copie" })).toBeVisible();
  await during(page, `${VEIL} button[aria-label="Chiudi"]`, COPY);
  await expect(copySheet(page)).toBeFocused();
  await expect(copySheet(page).getByRole("button", { name: "Fai 1 copia" })).toBeVisible();
  await page.keyboard.press("Tab");
  expect(await copySheet(page).evaluate((el) => el.contains(document.activeElement) && el !== document.activeElement)).toBe(true);
  // Mentre esce il clic va a quello che c'è sotto il velo
  const under = await page.evaluate(async (veil) => {
    const el = document.querySelector<HTMLElement>(veil)!;
    el.querySelector<HTMLElement>('button[aria-label="Chiudi"]')!.click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { there: el.isConnected, hit: el.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)) };
  }, VEIL);
  expect(under).toEqual({ there: true, hit: false });
  await expect(page.locator(VEIL)).toHaveCount(0);
  await expect(copyTile(page)).toBeFocused();

  // La riga che si apre: Esc mentre entra riporta il fuoco sulla riga
  await goTo(page, "Stampante");
  const row = maintenanceButton(page, "Pulisci");
  await expect(row).not.toHaveAttribute("aria-disabled");
  await during(page, "li > button[aria-expanded]", "Escape");
  await expect(page.locator(CONFIRM)).toHaveCount(0);
  await expect(row).toBeFocused();
  await expect(row).toHaveAttribute("aria-expanded", "false");
  // Un'altra riga mentre la prima esce: ne resta aperta una
  await row.click();
  await maintenanceButton(page, "Allinea").click();
  await expect(printerList(page, "Manutenzione").getByRole("group")).toHaveCount(1);
  await expect(page.locator(CONFIRM)).toHaveCount(1);
  await expect(page.locator(CONFIRM)).toHaveAttribute("aria-label", /allinea/);
});
