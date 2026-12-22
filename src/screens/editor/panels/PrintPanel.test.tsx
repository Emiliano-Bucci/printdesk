// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BorderlessMedia } from "../../../api";
import { CAPABILITIES } from "../../../e2e/scenarios";
import { allPages } from "../../../lib/pageRange";
import { choicesFor, defaultSettings } from "../../../lib/printOptions";
import { loadPrintSettings, savePrintSettings } from "../../../lib/storage";
import type { BorderlessState } from "../../../lib/useBorderless";
import type { CapabilitiesState } from "../../../lib/useCapabilities";
import type { PrintDraft } from "../../../lib/usePrintDraft";
import { usePrintSettings } from "../../../lib/usePrintSettings";
import { printLabel, PrintPanel } from "./PrintPanel";

const caps = { ...CAPABILITIES, zeroMargins: true };
const photo: BorderlessMedia = { keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000, mediaTypes: ["photographic-glossy"] };

const file = new File(["x"], "foto.jpg", { type: "image/jpeg" });
const draft: PrintDraft = {
  files: [file],
  doc: null,
  pages: 1,
  counting: false,
  error: null,
  addError: null,
  dragging: false,
  list: allPages(1),
  range: "",
  rangeError: null,
  setRange: () => {},
  picking: false,
  setPicking: () => {},
  toggle: () => {},
  move: () => {},
  fit: "fit",
  setFit: () => {},
  turns: {},
  rotate: () => {},
  choose: () => {},
  add: () => {},
  clear: () => {},
};

const capsState: CapabilitiesState = { caps, error: null, loading: false, ensure: () => {}, retry: () => {} };

function Panel({ borderless }: { borderless: BorderlessState }) {
  const print = usePrintSettings(capsState, borderless);
  return (
    <PrintPanel
      caps={capsState}
      print={print}
      borderlessLoading={borderless.loading}
      draft={draft}
      printerDown={false}
      printerBusy={false}
      duplex={{ reverse: false, upsideDown: false, checked: false }}
      onPrint={() => {}}
      onTestSheet={() => {}}
    />
  );
}

function show(borderless: BorderlessState) {
  render(<Panel borderless={borderless} />);
  // Una foto sola: il pulsante dice che stampa la foto (T13)
  return screen.getByRole("button", { name: "Stampa la foto" }) as HTMLButtonElement;
}

beforeEach(() => {
  localStorage.clear();
  // Senza bordi scelto l'ultima volta, su una foto 10 × 15
  const s = defaultSettings(choicesFor(caps));
  savePrintSettings({ ...s, media: photo.keyword, mediaType: "photographic-glossy", borderless: true });
});

afterEach(cleanup);

describe("PrintPanel e il senza bordi", () => {
  it("chiede le carte, e finché non arrivano non stampa: uscirebbe coi bordi", () => {
    const ensure = vi.fn();
    const print = show({ media: [], loading: true, ensure });
    expect(ensure).toHaveBeenCalled();
    expect(screen.getByText(/Chiedo alla stampante se stampa senza bordi/)).toBeTruthy();
    expect(print.disabled).toBe(true);
  });

  it("con le carte arrivate si stampa senza bordi", () => {
    const print = show({ media: [photo], loading: false, ensure: () => {} });
    expect(screen.queryByText(/Chiedo alla stampante/)).toBeNull();
    expect(print.disabled).toBe(false);
    // Senza bordi è una scelta della riga Margini (T13: niente più «Altre opzioni»)
    const margins = screen.getByRole("group", { name: "Margini" });
    expect(within(margins).getByRole("button", { name: "Senza bordi" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("La foto riempie il foglio: i bordi si tagliano un poco")).toBeTruthy();
  });

  it("su carta comune A4 non chiede niente", () => {
    savePrintSettings({ ...defaultSettings(choicesFor(caps)), borderless: true });
    const ensure = vi.fn();
    const print = show({ media: [], loading: false, ensure });
    expect(ensure).not.toHaveBeenCalled();
    expect(print.disabled).toBe(false);
  });
});

describe("printLabel", () => {
  it("dice cosa fa il pulsante", () => {
    expect(printLabel(1, false)).toBe("Stampa 1 pagina");
    expect(printLabel(3, false)).toBe("Stampa 3 pagine");
    expect(printLabel(3, false, 2)).toBe("Stampa 3 pagine × 2");
    expect(printLabel(1, false, 1)).toBe("Stampa 1 pagina");
    expect(printLabel(3, true)).toBe("Stampa i fronti (1° giro)");
    expect(printLabel(null, false)).toBe("Stampa");
    expect(printLabel(1, false, 1, true)).toBe("Stampa la foto");
    expect(printLabel(1, false, 2, true)).toBe("Stampa la foto × 2");
  });
});

describe("PrintPanel: «Senza bordi» scelto da A4 comune", () => {
  const pressed = (group: string, name: string) =>
    within(screen.getByRole("group", { name: group })).getByRole("button", { name }).getAttribute("aria-pressed") === "true";
  const paper = () => screen.getByRole("button", { name: /^Carta/ }).textContent;
  const waiting: BorderlessState = { media: [], loading: true, ensure: () => {} };
  /** Senza bordi appena scelto, con la domanda alla stampante in corso */
  const asking = () => {
    savePrintSettings(defaultSettings(choicesFor(caps)));
    const view = render(<Panel borderless={{ media: [], loading: false, ensure: () => {} }} />);
    fireEvent.click(screen.getByRole("button", { name: "Senza bordi" }));
    view.rerender(<Panel borderless={waiting} />);
    return view;
  };

  it("finché non si sa la carta resta quella, e non si stampa", () => {
    asking();
    expect(paper()).toBe("A4, carta comune");
    expect((screen.getByRole("button", { name: "Stampa la foto" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("arrivate le carte passa alla prima che va bene", () => {
    asking().rerender(<Panel borderless={{ media: [photo], loading: false, read: true, ensure: () => {} }} />);
    expect(paper()).toBe("10×15, fotografica lucida");
    expect(pressed("Margini", "Senza bordi")).toBe(true);
  });

  it("la richiesta fallita lascia la carta e non dice che la stampante non può", () => {
    asking().rerender(<Panel borderless={{ media: [], loading: false, read: true, failed: true, ensure: () => {} }} />);
    expect(paper()).toBe("A4, carta comune");
    expect(pressed("Margini", "Normali")).toBe(true);
    expect(screen.queryByText(/Questa stampante non stampa senza bordi/)).toBeNull();
    expect(screen.getAllByText(/non so se stampa senza bordi/).length).toBeGreaterThan(0);
  });

  it("una carta scelta mentre si aspetta resta, comunque vada", () => {
    const view = asking();
    fireEvent.click(screen.getByRole("button", { name: /^Carta/ }));
    fireEvent.change(screen.getByRole("combobox", { name: "Formato" }), { target: { value: "iso_a5_148x210mm" } });
    // Il senza bordi, mai arrivato, non resta ricordato
    expect(loadPrintSettings()).toMatchObject({ media: "iso_a5_148x210mm", borderless: false });
    view.rerender(<Panel borderless={{ media: [], loading: false, read: true, failed: true, ensure: () => {} }} />);
    expect(paper()).toBe("A5, carta comune");
    view.rerender(<Panel borderless={{ media: [photo], loading: false, read: true, ensure: () => {} }} />);
    expect(paper()).toBe("A5, carta comune");
  });
});

describe("PrintPanel: preset e Margini (T13)", () => {
  it("il preset Documento torna ad A4 comune, con i margini", () => {
    show({ media: [photo], loading: false, ensure: () => {} });
    fireEvent.click(screen.getByRole("button", { name: /^Documento/ }));
    expect(screen.getByRole("button", { name: /^Documento/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /^Carta/ }).textContent).toBe("A4, carta comune");
    const margins = screen.getByRole("group", { name: "Margini" });
    expect(within(margins).getByRole("button", { name: "Normali" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("una foto sola non ha le righe Pagine e Fronte e retro", () => {
    show({ media: [photo], loading: false, ensure: () => {} });
    expect(screen.getByText("Una foto sola: niente scelta di pagine né fronte e retro.")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Pagine" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Fronte e retro" })).toBeNull();
  });
});
