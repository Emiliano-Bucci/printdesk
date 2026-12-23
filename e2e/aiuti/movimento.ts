// Il movimento guardato fotogramma per fotogramma: un registratore nella pagina, e che cosa deve fare un pezzo che
// appare e sparisce (lib/motion.ts, components/Reveal.tsx). Serve l'app aperta con `motion: true`.
import type { Page } from "@playwright/test";
import { expect } from "../fixtures";

/** L'elemento in un fotogramma, o null se non è nel DOM */
export interface Frame {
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

/** Segna l'elemento a ogni fotogramma, dall'azione a quando è fermo da un po': al suo posto, o tolto (`end`) */
export async function record(page: Page, selector: string, end: "aperto" | "tolto", act: () => Promise<unknown>): Promise<(Frame | null)[]> {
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

export const present = (frames: (Frame | null)[]) => frames.filter((f) => f !== null);
const sorted = (values: number[], up: boolean) => values.every((v, i) => i === 0 || (up ? v >= values[i - 1] - 0.001 : v <= values[i - 1] + 0.001));

export interface Piece {
  name: string;
  selector: string;
  open: (page: Page) => Promise<unknown>;
  close: (page: Page) => Promise<unknown>;
  /** Si apre in altezza, oltre a sfumare */
  unfolds?: boolean;
}

/** Entra ed esce con un movimento, senza rimbalzi, e mentre esce è inerte */
export async function expectMoves(page: Page, { selector, open, close, unfolds }: Piece) {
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
}

/** Con «Riduci movimento» appare e sparisce subito */
export async function expectStill(page: Page, { selector, open, close }: Piece) {
  const entering = present(await record(page, selector, "aperto", () => open(page)));
  expect(entering.length).toBeGreaterThan(0);
  expect(entering.filter((f) => f.opacity !== 1 || f.moving), "già al suo posto").toEqual([]);
  const frames = await record(page, selector, "tolto", () => close(page));
  expect(frames.at(-1)).toBeNull();
  expect(present(frames).filter((f) => f.gone || f.moving), "sparisce subito").toEqual([]);
}
