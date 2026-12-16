// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BorderlessMedia } from "../../../api";
import { CAPABILITIES } from "../../../e2e/scenarios";
import { allPages } from "../../../lib/pageRange";
import { choicesFor, defaultSettings } from "../../../lib/printOptions";
import { savePrintSettings } from "../../../lib/storage";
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
  return screen.getByRole("button", { name: "Stampa 1 pagina" }) as HTMLButtonElement;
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
    // L'interruttore è nelle Altre opzioni, chiuse di solito
    fireEvent.click(screen.getByRole("button", { name: /Altre opzioni/ }));
    expect(screen.getByRole("switch", { name: "Senza bordi" }).getAttribute("aria-checked")).toBe("true");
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
  });
});
