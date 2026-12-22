// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { planSheets, startState } from "../../lib/printRun";
import { TurnSheets } from "./TurnSheets";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TurnSheets", () => {
  it("2 pagine in 2 copie: due fogli disegnati con lo stesso numero, senza chiavi doppie", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const plan = planSheets([1, 2], 2, { reverse: false, upsideDown: false });
    const run = { ...startState({ ...plan, pages: 2, copies: 2 }), phase: "turn" as const };
    const pages = plan.sheets.slice(0, plan.turnAt ?? 0).flatMap((s) => (s.page === null ? [] : [s.page]));
    expect(pages).toEqual([1, 1]);
    render(<TurnSheets run={run} pages={pages} />);
    const drawing = screen.getByRole("img", { name: "I fogli tornano nel vassoio con il lato bianco in alto" });
    expect([...drawing.querySelectorAll("[data-foglio]")].map((el) => el.textContent)).toEqual(["1", "1", "lato bianco su"]);
    expect(errors).not.toHaveBeenCalled();
  });
});
