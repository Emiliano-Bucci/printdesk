// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import bootScript from "../../public/tema.js?raw";
import { loadThemeChoice, saveThemeChoice } from "./storage";
import { chooseTheme, themeFor } from "./themeChoice";

const KEY = "printdesk.theme";
const shown = () => document.documentElement.dataset.theme;
const mac = (dark: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: dark, addEventListener: () => {} }));

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("tema", () => {
  it("tema: di base sistema", () => {
    expect(loadThemeChoice()).toBe("system");
    expect(themeFor("system", true)).toBe("dark");
    expect(themeFor("system", false)).toBe("light");
  });

  it("la scelta si ricorda, «Sistema» la toglie, un valore sconosciuto non vale", () => {
    saveThemeChoice("dark");
    expect(loadThemeChoice()).toBe("dark");
    saveThemeChoice("system");
    expect(localStorage.getItem(KEY)).toBeNull();
    localStorage.setItem(KEY, JSON.stringify("viola"));
    expect(loadThemeChoice()).toBe("system");
  });

  it("chiaro e scuro valgono qualunque sia il tema del Mac", () => {
    mac(true);
    chooseTheme("light");
    expect(shown()).toBe("light");
    mac(false);
    chooseTheme("dark");
    expect(shown()).toBe("dark");
  });

  it("tema.js, prima del primo disegno, mostra lo stesso tema dell'app", () => {
    const boot = new Function(bootScript);
    for (const saved of [null, '"light"', '"dark"', '"viola"', "{rotto"]) {
      for (const dark of [true, false]) {
        mac(dark);
        localStorage.clear();
        if (saved !== null) localStorage.setItem(KEY, saved);
        boot();
        expect(shown(), `${saved}, Mac ${dark ? "scuro" : "chiaro"}`).toBe(themeFor(loadThemeChoice()));
      }
    }
  });
});
