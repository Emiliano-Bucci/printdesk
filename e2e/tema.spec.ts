// Il tema nella barra laterale (T42, tavola cp/tema.html): Chiaro, Scuro e
// Sistema, che segue il Mac. Il tema che si vede è il fondo della barra.
import type { Page } from "@playwright/test";
import { expect, openApp, sidebar, test } from "./fixtures";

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
