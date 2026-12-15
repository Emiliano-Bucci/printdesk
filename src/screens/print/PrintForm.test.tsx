// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BorderlessMedia } from "../../api";
import { CAPABILITIES } from "../../e2e/scenarios";
import { choicesFor, defaultSettings } from "../../lib/printOptions";
import { savePrintSettings } from "../../lib/storage";
import type { BorderlessState } from "../../lib/useBorderless";
import type { PrintDraft } from "../../lib/usePrintDraft";
import { PrintForm } from "./PrintForm";

const caps = { ...CAPABILITIES, zeroMargins: true };
const photo: BorderlessMedia = { keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000, mediaTypes: ["photographic-glossy"] };

const draft: PrintDraft = {
  file: new File(["x"], "foto.jpg", { type: "image/jpeg" }),
  pages: 1,
  counting: false,
  error: null,
  dragging: false,
  range: "",
  setRange: () => {},
  choose: () => {},
  clear: () => {},
};

function show(borderless: BorderlessState) {
  render(
    <PrintForm
      caps={{ caps, error: null, loading: false, ensure: () => {}, retry: () => {} }}
      borderless={borderless}
      draft={draft}
      onPick={() => {}}
      printerDown={false}
      printerBusy={false}
      duplex={{ reverse: false, upsideDown: false, checked: false }}
      onPrint={() => {}}
      onTestSheet={() => {}}
    />,
  );
  return screen.getByRole("button", { name: "Stampa" }) as HTMLButtonElement;
}

beforeEach(() => {
  localStorage.clear();
  // Senza bordi scelto l'ultima volta, su una foto 10 × 15
  const s = defaultSettings(choicesFor(caps));
  savePrintSettings({ ...s, media: photo.keyword, mediaType: "photographic-glossy", borderless: true });
});

afterEach(cleanup);

describe("PrintForm e il senza bordi", () => {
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
    expect(screen.getByRole("button", { name: "Senza bordi" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("su carta comune A4 non chiede niente", () => {
    savePrintSettings({ ...defaultSettings(choicesFor(caps)), borderless: true });
    const ensure = vi.fn();
    const print = show({ media: [], loading: false, ensure });
    expect(ensure).not.toHaveBeenCalled();
    expect(print.disabled).toBe(false);
  });
});
