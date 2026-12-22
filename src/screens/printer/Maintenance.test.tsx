// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MaintenanceCommand, PrinterDetails } from "../../api";
import type { SavedPrinter } from "../../lib/storage";
import { usePrinterDetails, type PrinterDetailsState } from "../../lib/usePrinterDetails";
import { Maintenance } from "./Maintenance";

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(),
}));

const state: PrinterDetailsState = {
  details: null,
  failed: false,
  refresh: vi.fn(),
  run: null,
  starting: null,
  start: vi.fn(),
  dismiss: vi.fn(),
};

const row = () => screen.getByRole("button", { name: /^Pulisci le testine/ });

afterEach(cleanup);

describe("Maintenance", () => {
  it("una stampa chiude la conferma: il focus che era dentro torna sulla riga", () => {
    const { rerender } = render(<Maintenance details={state} now={0} />);
    fireEvent.click(row());
    const go = screen.getByRole("button", { name: "Pulisci le testine" });
    go.focus();
    rerender(<Maintenance details={state} locked="Non durante una stampa" now={0} />);
    expect(screen.queryByRole("group", { name: /^Conferma/ })).toBeNull();
    expect(document.activeElement).toBe(row());
  });

  it("con il focus altrove, la conferma si chiude e il focus resta dov'è", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    const { rerender } = render(<Maintenance details={state} now={0} />);
    fireEvent.click(row());
    outside.focus();
    rerender(<Maintenance details={state} locked="Non durante una scansione" now={0} />);
    expect(screen.queryByRole("group", { name: /^Conferma/ })).toBeNull();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it("dopo un comando finito e non chiuso, la regione di stato nasce vuota sulla riga del nuovo e poi si riempie", () => {
    const status = () => screen.getByRole("status");
    const align = () => screen.getAllByRole("listitem")[1];
    const done = { command: "clean", phase: "done", since: 0, until: 1, error: null } as const;
    const { rerender } = render(<Maintenance details={{ ...state, run: done }} now={2} />);
    expect(status().textContent).toContain("Dovrebbe aver finito");
    rerender(<Maintenance details={{ ...state, run: done, starting: "align" }} now={2} />);
    // L'esito di prima esce subito, senza aspettare quello nuovo
    expect(screen.queryByText(/^Dovrebbe aver finito/)?.closest("[inert]") ?? null).not.toBeNull();
    const region = status();
    expect(align().contains(region)).toBe(true);
    expect(region.textContent).toBe("");
    const running = { command: "align", phase: "running", since: 2, until: 60_002, error: null } as const;
    rerender(<Maintenance details={{ ...state, run: running }} now={2} />);
    expect(status()).toBe(region);
    expect(region.textContent).toContain("Sta allineando le cartucce");
    expect(within(align()).getByRole("progressbar").closest("button")).toBeNull();
  });
});

// T21/INV1: pulizia, allineamento e pagina di prova chiamano gli stessi
// comandi del backend di oggi (run_maintenance con target e command, dopo la
// conferma) e restano spenti durante una stampa o una scansione. Si guardano
// i comandi IPC e lo stato dei pulsanti, non i testi: le righe sono i `li`
// dell'elenco, nell'ordine della tavola (pulizia, allineamento, prova); il
// pulsante della riga è il suo primo pulsante, quello che fa partire il
// comando è il pulsante nuovo della conferma che non è «Annulla».
describe("manutenzione invariata", () => {
  const printer: SavedPrinter = { target: { host: "192.168.1.20" }, label: "OfficeJet 3833", uuid: "u1" };
  const details: PrinterDetails = {
    cartridges: { state: "unavailable" },
    pages: { state: "unavailable" },
    network: { state: "unavailable" },
    firmware: { state: "unavailable" },
    power: { state: "unavailable" },
    commands: { state: "ok", value: ["clean", "align", "test-page"] },
  };
  const COMMANDS: MaintenanceCommand[] = ["clean", "align", "test-page"];
  const mocked = vi.mocked(invoke);

  function Page({ locked }: { locked?: string }) {
    const state = usePrinterDetails(printer, true);
    return <Maintenance details={state} locked={locked} now={0} />;
  }

  const rows = () => screen.getAllByRole("listitem");
  const buttonsOf = (li: HTMLElement) => within(li).queryAllByRole("button");
  const isOff = (b: HTMLElement) => b.hasAttribute("disabled") || b.getAttribute("aria-disabled") === "true";
  const maintenanceCalls = () => mocked.mock.calls.filter(([cmd]) => cmd === "run_maintenance");

  beforeEach(() => {
    mocked.mockReset();
    mocked.mockImplementation(async (cmd: string) => {
      if (cmd === "printer_details") return details;
      if (cmd === "run_maintenance") return 150_000;
      throw new Error(`comando inatteso: ${cmd}`);
    });
  });

  for (const [i, command] of COMMANDS.entries()) {
    it(`${command}: dopo la conferma chiama run_maintenance con target e comando`, async () => {
      render(<Page />);
      await waitFor(() => expect(rows()).toHaveLength(3));
      const li = rows()[i];
      const press = buttonsOf(li)[0];
      await waitFor(() => expect(isOff(press)).toBe(false));

      fireEvent.click(press);
      // Aprire la conferma non manda niente
      await waitFor(() => expect(buttonsOf(li).filter((b) => b !== press && b.textContent?.trim() !== "Annulla")).toHaveLength(1));
      expect(maintenanceCalls()).toEqual([]);

      const [go] = buttonsOf(li).filter((b) => b !== press && b.textContent?.trim() !== "Annulla");
      fireEvent.click(go);
      await waitFor(() => expect(maintenanceCalls()).toEqual([["run_maintenance", { target: printer.target, command }]]));
    });
  }

  for (const locked of ["Non durante una stampa", "Non durante una scansione"]) {
    it(`${locked}: tutti spenti, e non parte niente`, async () => {
      render(<Page locked={locked} />);
      await waitFor(() => expect(mocked).toHaveBeenCalledWith("printer_details", { target: printer.target, manual: false }));
      await waitFor(() => expect(rows()).toHaveLength(3));
      for (const li of rows()) {
        const before = buttonsOf(li);
        expect(before.length).toBeGreaterThan(0);
        for (const b of before) expect(isOff(b)).toBe(true);
        fireEvent.click(before[0]);
        expect(buttonsOf(li)).toHaveLength(before.length);
      }
      expect(maintenanceCalls()).toEqual([]);
    });
  }
});
