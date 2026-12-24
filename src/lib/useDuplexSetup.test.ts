// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { DUPLEX_GUESS, loadDuplex, type SavedPrinter } from "./storage";
import { useDuplexSetup } from "./useDuplexSetup";

const casa: SavedPrinter = { target: { host: "192.168.1.20" }, label: "OfficeJet 3830", uuid: "u1" };
const envy: SavedPrinter = { target: { host: "192.168.1.88" }, label: "Envy 6000", uuid: "u2" };

beforeEach(() => localStorage.clear());

it("con un'altra stampante valgono le sue scelte, e tornando quelle di prima", () => {
  const { result, rerender } = renderHook(({ p }) => useDuplexSetup(p), { initialProps: { p: casa } });
  act(() => result.current[1]({ reverse: true, upsideDown: true }));
  const checked = { reverse: true, upsideDown: true, checked: true };
  expect(result.current[0]).toEqual(checked);

  rerender({ p: envy });
  expect(result.current[0]).toEqual(DUPLEX_GUESS);
  act(() => result.current[1]({ reverse: false, upsideDown: true }));
  expect(loadDuplex(casa)).toEqual(checked);

  rerender({ p: casa });
  expect(result.current[0]).toEqual(checked);
});
