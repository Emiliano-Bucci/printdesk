// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrinterDetailsState } from "../../lib/usePrinterDetails";
import { Maintenance } from "./Maintenance";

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
    const { rerender } = render(<Maintenance details={state} />);
    fireEvent.click(row());
    const go = screen.getByRole("button", { name: "Pulisci le testine" });
    go.focus();
    rerender(<Maintenance details={state} locked="Non durante una stampa" />);
    expect(screen.queryByRole("group", { name: /^Conferma/ })).toBeNull();
    expect(document.activeElement).toBe(row());
  });

  it("con il focus altrove, la conferma si chiude e il focus resta dov'è", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    const { rerender } = render(<Maintenance details={state} />);
    fireEvent.click(row());
    outside.focus();
    rerender(<Maintenance details={state} locked="Non durante una scansione" />);
    expect(screen.queryByRole("group", { name: /^Conferma/ })).toBeNull();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});
