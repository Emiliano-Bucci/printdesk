// Il tema nella barra laterale (T42, tavola cp/scrivania.html): Chiaro, Scuro e
// Sistema, che segue il Mac. Il tema che si vede è il fondo della barra.
import type { Page } from "@playwright/test";
import { rapporto } from "../src/lib/contrasto";
import { expect, navItem, openApp, sidebar, test } from "./fixtures";

const choice = (page: Page, name: "Chiaro" | "Scuro" | "Sistema") =>
  sidebar(page).first().getByRole("group", { name: "Tema" }).getByRole("button", { name, exact: true });

/** Quanto è chiaro il fondo della barra laterale: sopra la metà è il tema chiaro */
const shown = (page: Page) =>
  sidebar(page).first().evaluate((el) => {
    const [r, g, b] = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)!.map(Number);
    return (r + g + b) / 3 > 128 ? "chiaro" : "scuro";
  });

test("tema: scelta a mano", async ({ page }) => {
  for (const mac of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mac });
    await openApp(page);
    for (const [name, theme] of [["Scuro", "scuro"], ["Chiaro", "chiaro"]] as const) {
      await choice(page, name).click();
      await expect(choice(page, name)).toHaveAttribute("aria-pressed", "true");
      await expect(choice(page, "Sistema")).toHaveAttribute("aria-pressed", "false");
      await expect.poll(() => shown(page), `${name} con il Mac ${mac}`).toBe(theme);
      // Anche i campi e le barre di scorrimento del sistema
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(theme === "scuro" ? "dark" : "light");
    }
  }
});

test("tema: sistema", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openApp(page);
  // Di base, senza una scelta
  await expect(choice(page, "Sistema")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => shown(page)).toBe("chiaro");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => shown(page), "il Mac cambia ad app aperta").toBe("scuro");

  // Una scelta a mano non segue il Mac; tornando a Sistema sì
  await choice(page, "Chiaro").click();
  await expect.poll(() => shown(page)).toBe("chiaro");
  await page.emulateMedia({ colorScheme: "light" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => shown(page)).toBe("chiaro");
  await choice(page, "Sistema").click();
  await expect.poll(() => shown(page)).toBe("scuro");
});

test("tema: ricordato", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  // Il tema della pagina quando nasce <body>, prima che ci sia qualcosa da disegnare
  await page.addInitScript(() => {
    const seen = new MutationObserver(() => {
      if (!document.body) return;
      seen.disconnect();
      (window as unknown as { __firstTheme?: string }).__firstTheme = document.documentElement.dataset.theme;
    });
    seen.observe(document, { childList: true, subtree: true });
  });
  const first = () => page.evaluate(() => (window as unknown as { __firstTheme?: string }).__firstTheme);
  await openApp(page);
  expect(await first()).toBe("light");
  await choice(page, "Scuro").click();

  await page.reload();
  await expect(choice(page, "Scuro")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => shown(page)).toBe("scuro");
  expect(await first(), "mai prima l'altro tema").toBe("dark");
});

test("tema: l'anello del fuoco si vede sulla scelta e sulle altre", async ({ page }) => {
  await openApp(page);
  /** Contrasto fra l'anello e il fondo su cui sta (l'icona se è piena, se no la guida), a transizioni finite */
  const ring = async (name: "Chiaro" | "Scuro" | "Sistema") => {
    const seen = await choice(page, name).evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((a) => a.finished));
      const own = getComputedStyle(el);
      return { style: own.outlineStyle, color: own.outlineColor, back: [own.backgroundColor, getComputedStyle(el.parentElement!).backgroundColor] };
    });
    return { outline: seen.style, contrast: rapporto(seen.color, seen.back) };
  };
  for (const chosen of ["Chiaro", "Scuro"] as const) {
    await choice(page, chosen).click();
    // Il fuoco arriva da tastiera: Tab dalla voce Stampante
    await navItem(page, "Stampanti").focus();
    for (const name of ["Chiaro", "Scuro", "Sistema"] as const) {
      await page.keyboard.press("Tab");
      await expect(choice(page, name)).toBeFocused();
      const { outline, contrast } = await ring(name);
      expect(outline).toBe("solid");
      expect(contrast, `${name}, tema ${chosen}`).toBeGreaterThanOrEqual(3);
    }
  }
});
