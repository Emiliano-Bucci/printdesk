// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { BorderlessMedia, Capabilities } from "../api";
import type { BorderlessState } from "./useBorderless";
import type { CapabilitiesState } from "./useCapabilities";
import { usePrintSettings } from "./usePrintSettings";

const caps = {
  caps: {
    jpeg: true,
    zeroMargins: true,
    media: [
      { keyword: "iso_a4_210x297mm", widthHmm: 21000, heightHmm: 29700 },
      { keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000 },
    ],
    defaultMedia: "iso_a4_210x297mm",
    mediaTypes: ["stationery", "photographic-glossy"],
    defaultMediaType: "stationery",
    qualities: ["normal"],
    defaultQuality: "normal",
    color: true,
    monochrome: true,
  } satisfies Capabilities,
  error: null,
  loading: false,
  ensure: () => {},
  retry: () => {},
} satisfies CapabilitiesState;
const photo: BorderlessMedia = { keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000, mediaTypes: null };
const borderless = (printer: string, media: BorderlessMedia[] | null): BorderlessState => ({
  media: media ?? [],
  loading: !media,
  read: !!media,
  failed: false,
  printer,
  ensure: vi.fn(),
});

beforeEach(() => localStorage.clear());

it("cambio stampante: «Senza bordi» chiesto a una non cambia la carta quando risponde l'altra", () => {
  const { result, rerender } = renderHook(({ b }) => usePrintSettings(caps, b), { initialProps: { b: borderless("a", null) } });
  act(() => result.current.chooseBorderless());
  expect(result.current.borderlessAsking).toBe(true);
  rerender({ b: borderless("b", null) });
  expect(result.current.borderlessAsking).toBe(false);
  rerender({ b: borderless("b", [photo]) });
  expect(result.current).toMatchObject({ borderless: false, borderlessNews: null });
  expect(result.current.settings?.media).toBe("iso_a4_210x297mm");
});

it("cambio stampante: la risposta della stessa invece vale", () => {
  const { result, rerender } = renderHook(({ b }) => usePrintSettings(caps, b), { initialProps: { b: borderless("a", null) } });
  act(() => result.current.chooseBorderless());
  rerender({ b: borderless("a", [photo]) });
  expect(result.current.settings).toMatchObject({ media: "om_small-photo_100x150mm", borderless: true });
});
