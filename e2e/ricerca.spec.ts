// La Ricerca della stampante: il primo avvio, le stampanti trovate (Usa
// questa), l'indirizzo a mano quando non si trova niente, e la finestra con la
// ricerca aperta.
import {
  countChoosers,
  dropPdf,
  desk,
  editorClose,
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  goTo,
  openApp,
  pillPart,
  sections,
  test,
  zoneWord,
} from "./fixtures";

test("primo avvio: ricerca, scelta della stampante, stato", async ({ page }) => {
  await openApp(page, { savedPrinter: false });

  await expect(page.getByText("Cerco la tua stampante sulla rete Wi‑Fi.")).toBeVisible();
  await expect(page.getByText("Ricerca finita.")).toBeVisible();
  await expect(page.getByText("HP OfficeJet 3830 series").first()).toBeVisible();
  await expectNoLayoutShift(page);

  await page.getByRole("button", { name: "Usa questa" }).click();
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(desk(page)).toBeVisible();
  // I livelli dell'inchiostro arrivati: le due cartucce piccole della pillola
  await expect(pillPart(page, "cartridge")).toHaveCount(2);
  await expectBackendHealthy(page);
});

test("salvata con un fe80:: da una versione vecchia: si dimentica e si riparte dalla ricerca", async ({ page }) => {
  await page.addInitScript(() => {
    const target = { host: "fe80::10%en0", port: 631, path: "ipp/print" };
    localStorage.setItem("printdesk.printer", JSON.stringify({ target, label: "OfficeJet 3830", uuid: null }));
  });
  await openApp(page, { savedPrinter: false });

  await expect(page.getByText("Ricerca finita.")).toBeVisible();
  await page.getByRole("button", { name: "Usa questa" }).click();
  await expect(zoneWord(page)).toHaveText("Pronta");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("printdesk.printer") ?? "null"));
  expect(saved.target.host).toBe("192.168.1.20");
  await expectBackendHealthy(page);
});

test("nessuna stampante in rete: lo dice a parole e propone l'indirizzo", async ({ page }) => {
  await openApp(page, { scenario: "nessuna-stampante", savedPrinter: false });
  await expect(page.getByText("Nessuna stampante trovata.")).toBeVisible();
  await expect(page.getByText("Non ho trovato stampanti.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /Indirizzo IP/ })).toBeVisible();
  await expectNoLayoutShift(page);
});

test("con la ricerca aperta ⌘O e il trascinamento non fanno niente", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  // «Cambia stampante» sta nella pagina Stampante (T6: il blocco di stato non c'è più)
  await goTo(page, "Stampante");
  await page.getByRole("main").getByRole("button", { name: "Cambia stampante" }).click();
  await expect(sections(page)).toHaveCount(0);

  const choosers = countChoosers(page);
  await page.keyboard.press("Meta+O");
  await dropPdf(page, "bolletta.pdf", 2);
  await page.waitForTimeout(300);
  expect(choosers.n).toBe(0);
  await expect(editorClose(page)).toHaveCount(0);
  await expect(page.getByText("bolletta.pdf")).toHaveCount(0);
});
