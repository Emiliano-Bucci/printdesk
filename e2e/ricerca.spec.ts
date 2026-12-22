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
import {
  addressField,
  connect,
  hasSignalBorder,
  noAnswer,
  searchAgain,
  searchTitle,
  useThis,
  writeAddress,
} from "./aiuti/ricerca";

test("primo avvio: ricerca, scelta della stampante, stato", async ({ page }) => {
  await openApp(page, { savedPrinter: false });

  await expect(page.getByText("Cerco la tua stampante sulla rete Wi‑Fi.")).toBeVisible();
  // T10: a ricerca finita il titolo lo dice, «Ricerca finita.» non c'è più
  await expect(searchTitle(page, "Ho trovato 1 stampante")).toBeVisible();
  await expect(page.getByText("Ricerca finita.")).toHaveCount(0);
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

  await expect(searchTitle(page, "Ho trovato 1 stampante")).toBeVisible();
  await page.getByRole("button", { name: "Usa questa" }).click();
  await expect(zoneWord(page)).toHaveText("Pronta");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("printdesk.printer") ?? "null"));
  expect(saved.target.host).toBe("192.168.1.20");
  await expectBackendHealthy(page);
});

test("nessuna stampante in rete: lo dice a parole e propone l'indirizzo", async ({ page }) => {
  await openApp(page, { scenario: "nessuna-stampante", savedPrinter: false });
  await expect(searchTitle(page, "Non ho trovato stampanti")).toBeVisible();
  await expect(addressField(page)).toBeVisible();
  await expectNoLayoutShift(page);
});

// T10/AC1: le stampanti trovate, una riga per stampante (cp/ricerca)
test("ricerca: trovate", async ({ page }) => {
  await openApp(page, { scenario: "cp-ricerca-due", savedPrinter: false });

  await expect(searchTitle(page, "Ho trovato 2 stampanti")).toBeVisible();
  await expect(page.getByText("Scegli quella da usare. Mac e stampante devono essere sulla stessa rete Wi-Fi.")).toBeVisible();
  // Una riga per stampante: modello, indirizzo e cosa sa fare, «Usa questa»
  await expect(page.getByText("HP OfficeJet 3830 series", { exact: true })).toBeVisible();
  await expect(page.getByText("192.168.1.20, stampa e scansione", { exact: true })).toBeVisible();
  await expect(page.getByText("Brother HL-L2350DW", { exact: true })).toBeVisible();
  await expect(page.getByText("192.168.1.77, solo stampa", { exact: true })).toBeVisible();
  await expect(useThis(page)).toHaveCount(2);
  // Sotto l'elenco: cercare di nuovo, o scrivere l'indirizzo
  await expect(searchAgain(page)).toBeVisible();
  await expect(searchAgain(page)).toBeEnabled();
  await expect(page.getByText("Non la vedi?")).toBeVisible();
  await expect(writeAddress(page)).toBeVisible();
  await expectNoLayoutShift(page);

  // Il secondo «Usa questa» è quello della riga della Brother
  await useThis(page).nth(1).click();
  await expect(zoneWord(page)).toHaveText("Pronta");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("printdesk.printer") ?? "null"));
  expect(saved.target.host).toBe("192.168.1.77");
});

// T10/AC2: nessuna stampante, l'indirizzo già aperto sotto (cp/ricerca-nessuna)
test("ricerca: nessuna", async ({ page }) => {
  await openApp(page, { scenario: "nessuna-stampante", savedPrinter: false });

  await expect(searchTitle(page, "Non ho trovato stampanti")).toBeVisible();
  await expect(
    page.getByText("Controlla che sia accesa e che la spia Wi-Fi sia fissa. Poi cerca di nuovo, o scrivi l'indirizzo."),
  ).toBeVisible();
  await expect(searchAgain(page)).toBeVisible();
  await expect(searchAgain(page)).toBeEnabled();
  // La sezione dell'indirizzo, con il campo e «Collega», senza clic in più
  await expect(page.getByRole("heading", { name: "Conosci l'indirizzo?", exact: true })).toBeVisible();
  await expect(page.getByText("Lo trovi nel rapporto di rete, che si stampa dal pannello della stampante.")).toBeVisible();
  await expect(addressField(page)).toBeVisible();
  await expect(addressField(page)).toBeEditable();
  await expect(connect(page)).toBeVisible();
  // «Nessuna stampante trovata.» e «Inserisci IP a mano» di prima non ci sono più
  await expect(page.getByText("Nessuna stampante trovata.")).toHaveCount(0);
  await expect(useThis(page)).toHaveCount(0);
});

// T10/AC3: l'indirizzo scritto non risponde, l'errore sotto il campo bordato di rosso
test("ricerca: indirizzo che non risponde", async ({ page }) => {
  await openApp(page, { scenario: "cp-ricerca-nessuna", savedPrinter: false });
  await expect(searchTitle(page, "Non ho trovato stampanti")).toBeVisible();

  const field = addressField(page);
  await field.fill("192.168.1.20");
  await connect(page).click();

  const error = page.getByText(noAnswer("192.168.1.20"), { exact: true });
  await expect(error).toBeVisible();
  // Sotto il campo
  const fieldBox = (await field.boundingBox())!;
  const errorBox = (await error.boundingBox())!;
  expect(errorBox.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height);
  // Il campo bordato di rosso, e segnato come non valido
  await page.mouse.move(10, 700);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect.poll(() => hasSignalBorder(field)).toBe(true);
  await expect(field).toHaveAttribute("aria-invalid", "true");
  // La stampante non c'è: si resta nella ricerca, «Collega» di nuovo acceso
  await expect(connect(page)).toBeEnabled();
  await expect(sections(page)).toHaveCount(0);
});

// T10/AC4: dalla stampante salvata alla ricerca, e di nuovo indietro
test("ricerca: torna alla stampante di prima", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Stampante");
  await page.getByRole("main").getByRole("button", { name: "Cambia stampante" }).click();

  // La Ricerca di T10, con la sua via d'uscita
  await expect(searchTitle(page, "Ho trovato 1 stampante")).toBeVisible();
  const back = page.getByRole("button", { name: "Torna alla stampante di prima" });
  await expect(back).toBeVisible();
  await back.click();

  await expect(searchTitle(page, "Ho trovato 1 stampante")).toHaveCount(0);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(sections(page).first()).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("printdesk.printer") ?? "null"));
  expect(saved.target.host).toBe("192.168.1.20");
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
