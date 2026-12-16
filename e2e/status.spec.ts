// Ricerca della stampante, blocco di stato e pagina Stampante, in ogni scenario.
import {
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  goTo,
  navItem,
  openApp,
  restartLayoutWatch,
  setScenario,
  type ScenarioName,
  test,
  waitForCalls,
  zone,
  zoneWord,
} from "./fixtures";

test("primo avvio: ricerca, scelta della stampante, stato", async ({ page }) => {
  await openApp(page, { savedPrinter: false });

  await expect(page.getByText("Cerco la tua stampante sulla rete Wi‑Fi.")).toBeVisible();
  await expect(page.getByText("Ricerca finita.")).toBeVisible();
  await expect(page.getByText("HP OfficeJet 3830 series").first()).toBeVisible();
  await expectNoLayoutShift(page);

  await page.getByRole("button", { name: "Usa questa" }).click();
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await expect(page.getByRole("heading", { name: "Cosa facciamo oggi?" })).toBeVisible();
  await expect(zone(page)).toContainText("80%");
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
  await expect(zoneWord(page)).toHaveText("Pronta.");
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

test("avvio con la stampante salvata: nessuno spostamento finché arrivano i dati", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await expect(zone(page)).toContainText("80%");
  // Due giri di aggiornamento
  await waitForCalls(page, "printer_status", 2);
  await expectNoLayoutShift(page);
  await expectBackendHealthy(page);
});

// Ogni problema si legge a parole, non solo dal colore
const PROBLEMS = [
  { scenario: "carta-finita", word: "Serve carta.", title: "Carta finita", heading: "Carica la carta" },
  { scenario: "coperchio-aperto", word: "In pausa.", title: "Sportello aperto", heading: "Chiudi lo sportello" },
  { scenario: "carta-inceppata", word: "In pausa.", title: "Carta inceppata", heading: "Togli il foglio" },
] as const;

for (const p of PROBLEMS) {
  test(`${p.scenario}: avviso a parole`, async ({ page }) => {
    await openApp(page, { scenario: p.scenario });
    await expect(zoneWord(page)).toHaveText(p.word);
    await expect(page.getByRole("heading", { name: p.heading })).toBeVisible();
    await expect(page.getByText(p.title).first()).toBeVisible();
    await expectNoLayoutShift(page);
  });
}

test("inchiostro basso: avviso che non ferma la stampa", async ({ page }) => {
  await openApp(page, { scenario: "inchiostro-basso" });
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await expect(page.getByText("Inchiostro in esaurimento")).toBeVisible();
  await expect(page.getByText(/12%/).first()).toBeVisible();
  await expectNoLayoutShift(page);
});

test("in stampa da un altro computer", async ({ page }) => {
  await openApp(page, { scenario: "in-stampa" });
  await expect(zoneWord(page)).toHaveText("In stampa.");
  await expectNoLayoutShift(page);
});

test("risparmio energetico: l'etichetta c'è già dallo stato salvato, niente si sposta", async ({ page }) => {
  // Il primo stato non sa ancora del risparmio (null): l'etichetta salvata resta
  await openApp(page, { scenario: "risparmio-da-leggere", savedStatus: "risparmio-energetico" });
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await expect(zone(page).getByText("Risparmio energetico")).toBeVisible();
  await waitForCalls(page, "printer_status", 2);
  await expect(zone(page).getByText("Risparmio energetico")).toBeVisible();
  await expectNoLayoutShift(page);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("printdesk.lastStatus")!).powerSave);
  expect(saved).toBe(true);
});

test("risparmio energetico: quando stampa, l'etichetta sparisce", async ({ page }) => {
  await openApp(page, { scenario: "risparmio-energetico" });
  await expect(zone(page).getByText("Risparmio energetico")).toBeVisible();
  await setScenario(page, "in-stampa");
  await expect(zoneWord(page)).toHaveText("In stampa.", { timeout: 5_000 });
  await expect(zone(page).getByText("Risparmio energetico")).toHaveCount(0);
});

test("non risponde, poi torna", async ({ page }) => {
  await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
  await expect(zoneWord(page)).toHaveText("Non risponde.");
  // Sulla Scrivania una scheda corta, che dice a parole quale dei due casi è.
  // Niente role="alert": lo annuncia già la parola del blocco
  const short = page.getByRole("region", { name: "La stampante non risponde" });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(short).toContainText(/Ultimo contatto/);
  await expect(short.getByRole("button", { name: "Riprova" })).toBeEnabled();
  // I riquadri restano cliccabili: il motivo lo dice la pagina dove si arriva
  await expect(page.getByRole("main").getByRole("button", { name: /^Stampa un file/ })).toBeEnabled();
  // Cosa fare porta alla pagina Stampante, con i passi
  await short.getByRole("button", { name: "Cosa fare" }).click();
  await expect(navItem(page, "Stampante")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("È accesa?")).toBeVisible();

  // Torna: cambia disposizione (voluto), poi resta ferma
  await setScenario(page, "pronta");
  await expect(zoneWord(page)).toHaveText("Pronta.", { timeout: 5_000 });
  // Dopo l'animazione tra le due disposizioni (restartLayoutWatch la aspetta)
  await restartLayoutWatch(page);
  await waitForCalls(page, "printer_status", 2);
  await expectNoLayoutShift(page);
});

test("la stampa si blocca: lo dice, non insiste, e il Riprova chiede subito", async ({ page }) => {
  await openApp(page, { scenario: "stampa-bloccata", savedStatus: "pronta" });
  await expect(zone(page).getByRole("heading", { level: 1 })).toHaveText("Non stampa.");
  const short = page.getByRole("region", { name: "La stampante non stampa" });
  await expect(short).toContainText("lo scanner risponde");
  await short.getByRole("button", { name: "Cosa fare" }).click();
  await expect(navItem(page, "Stampante")).toHaveAttribute("aria-current", "page");
  // Lo stesso titolo della scheda corta
  const card = page.getByRole("alert", { name: "La stampante non stampa" });
  await expect(card).toContainText("Non serve staccare il cavo.");
  await expect(card.getByRole("button", { name: "Scansiona" })).toBeVisible();
  // Niente ricerca in rete: la stampante è accesa e allo stesso indirizzo
  await expect(page.getByText("È accesa?")).toHaveCount(0);

  // Il prossimo controllo aspetta retryInMs (1,5 s), non i soliti 10 s × 0,1:
  // dal primo giro automatico, che risponde "stalled", al secondo (quelli a
  // mano, del Riprova, non contano). Il doppio montaggio di React in sviluppo
  // non aggiunge letture (usePoll). La pagina headless ha il fuoco (WebKit e
  // Chromium): senza, il giro sarebbe di 6 s, oltre l'attesa qui sotto
  const statusCalls = () => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status"));
  const autoCalls = async () =>
    (await statusCalls()).filter((c) => (c.args as { manual?: boolean }).manual !== true);
  await expect.poll(async () => (await autoCalls()).length, { timeout: 5_000 }).toBeGreaterThanOrEqual(2);
  const [stalled, next] = await autoCalls();
  // Le ore sono dell'inizio di ogni chiamata e la risposta arriva 120 ms dopo
  // (mockBackend.ts): 1,5 s più la risposta, con un margine per gli arrotondamenti
  expect(next.at - stalled.at).toBeGreaterThanOrEqual(1_600);

  await card.getByRole("button", { name: "Riprova" }).click();
  await expect.poll(async () => (await statusCalls()).at(-1)?.args).toMatchObject({ manual: true });
  for (const box of await card.getByRole("button").all()) {
    expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }

  await setScenario(page, "pronta");
  await expect(zone(page).getByRole("heading", { level: 1 })).toHaveText("Pronta.", { timeout: 5_000 });
  await expectBackendHealthy(page);
});

test("la carta finisce mentre guardo lo stato: cambia schermata, poi resta ferma", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await setScenario(page, "carta-finita");
  await expect(zoneWord(page)).toHaveText("Serve carta.", { timeout: 3_000 });
  await expect(page.getByRole("heading", { name: "Carica la carta" })).toBeVisible();
  await restartLayoutWatch(page);
  await waitForCalls(page, "printer_status", 2);
  await expectNoLayoutShift(page);
});

// Senza uno stato salvato la prima lettura non sa che parola avrà: il blocco
// di stato ha comunque la sua misura fissa, e un avviso non la cambia.
test("prima lettura senza stato salvato, con un avviso: il blocco non cambia misura", async ({ page }) => {
  await openApp(page, { scenario: "carta-finita", savedStatus: false });
  await expect(zoneWord(page)).toHaveText("Serve carta.");
  const sizes = await page.evaluate(() => window.__layout.zone);
  expect(sizes).toHaveLength(1);
});

// Il blocco di stato, grande sulla Scrivania e piccolo nelle altre pagine:
// stessa parola, stessa misura in ogni stato, e lo stato sempre scritto (il
// colore della parola aiuta, ma da solo non dice niente)
/** stopped: la stampante si è fermata (stato IPP "stopped"), quindi "Ferma" accanto alla parola */
const BLOCKS: { scenario: ScenarioName; word: string; saved?: ScenarioName; powerSave?: boolean; stopped?: boolean }[] = [
  { scenario: "pronta", word: "Pronta." },
  { scenario: "carta-finita", word: "Serve carta.", stopped: true },
  { scenario: "coperchio-aperto", word: "In pausa.", stopped: true },
  { scenario: "carta-inceppata", word: "In pausa.", stopped: true },
  { scenario: "inchiostro-basso", word: "Pronta." },
  { scenario: "in-stampa", word: "In stampa." },
  { scenario: "non-risponde", word: "Non risponde.", saved: "pronta" },
  { scenario: "stampa-bloccata", word: "Non stampa.", saved: "pronta" },
  { scenario: "risparmio-energetico", word: "Pronta.", powerSave: true },
];

for (const b of BLOCKS) {
  test(`blocco di stato grande e piccolo: ${b.scenario}`, async ({ page }) => {
    await openApp(page, { scenario: b.scenario, savedStatus: b.saved ?? true });
    const check = async (height: number) => {
      await expect(zoneWord(page)).toHaveText(b.word);
      await expect(zone(page).getByText("Risparmio energetico")).toHaveCount(b.powerSave ? 1 : 0);
      await expect(zone(page).getByRole("button", { name: "Cambia stampante" })).toBeEnabled();
      expect((await zone(page).boundingBox())!.height).toBe(height);
    };
    await check(410);
    await expect(zone(page).getByRole("button", { name: "Dettagli" })).toBeVisible();
    const stopped = b.stopped ? 1 : 0;
    await expect(zone(page).getByText("Ferma", { exact: true })).toHaveCount(stopped);
    const inks = await zone(page).getByText(/^\d+%$/).allTextContents();

    await goTo(page, "Documenti");
    await check(300);
    await expect(zone(page).getByRole("button", { name: "Dettagli" })).toHaveCount(0);
    await expect(zone(page).getByText("Ferma", { exact: true })).toHaveCount(stopped);
    expect(await zone(page).getByText(/^\d+%$/).allTextContents()).toEqual(inks);
  });
}

test("Scrivania con il coperchio aperto: la scheda dell'avviso sopra i riquadri, con Fatto, controlla", async ({ page }) => {
  await openApp(page, { scenario: "coperchio-aperto" });
  await expect(zoneWord(page)).toHaveText("In pausa.");
  const card = page.getByRole("main").getByRole("alert");
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("button", { name: "Fatto, controlla" })).toBeEnabled();
  await expect(page.getByRole("heading", { name: "Cosa facciamo oggi?" })).toHaveCount(0);
  // I riquadri restano cliccabili, e sotto la scheda
  const tile = page.getByRole("main").getByRole("button", { name: /^Stampa un file/ });
  await expect(tile).toBeEnabled();
  expect((await tile.boundingBox())!.y).toBeGreaterThan((await card.boundingBox())!.y);

  const before = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length);
  await card.getByRole("button", { name: "Fatto, controlla" }).click();
  await expect.poll(() => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length)).toBeGreaterThan(before);
});

test("Pannello web apre l'indirizzo della stampante nel browser", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await goTo(page, "Stampante");
  await page.getByText("Dettagli tecnici").click();
  await page.evaluate(() => (window.__e2e.calls.length = 0));
  await page.getByRole("button", { name: "Pannello web", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "plugin:opener|open_url").map((c) => (c.args as { url: string }).url)))
    .toEqual(["http://192.168.1.20/"]);
});

test("pagina Stampante: stato, cartucce, collegamento; dettagli tecnici chiusi", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await zone(page).getByRole("button", { name: "Dettagli e manutenzione" }).click();
  await expect(page.getByRole("navigation", { name: "Sezioni" }).getByRole("button", { name: "Stampante" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2 })).toHaveText("Pronta.");
  await expect(main.getByText("Nero · cartuccia 302")).toBeVisible();
  await expect(main.getByRole("img", { name: "Nero al 80 per cento" })).toBeVisible();
  // "Cambia stampante" una volta sola: nella scheda, non anche nel blocco
  await expect(page.getByRole("button", { name: "Cambia stampante" })).toHaveCount(1);
  await expect(zone(page).getByRole("button", { name: "Cambia stampante" })).toHaveCount(0);
  const link = main.getByRole("region", { name: "Collegamento" });
  await expect(link).toContainText("192.168.1.20");
  await expect(link).toContainText("adesso");

  // Chiusi di partenza: si aprono con un clic
  await expect(link.getByText(/^Aggiornato alle/)).toBeHidden();
  await link.getByText("Dettagli tecnici").click();
  await expect(link.getByText(/^Aggiornato alle/)).toBeVisible();
  await expect(link).toContainText("idle");
  await expect(link.getByRole("button", { name: "Aggiorna ora" })).toBeVisible();
  await expectBackendHealthy(page);
});

test("la stampante cambia indirizzo: chiede prima di usare quello nuovo", async ({ page }) => {
  await openApp(page, { scenario: "nuovo-indirizzo", savedStatus: "pronta" });
  await expect(zoneWord(page)).toHaveText("Non risponde.");
  const card = page.getByRole("alert", { name: "Nuovo indirizzo" });
  await expect(card).toContainText("192.168.1.40", { timeout: 10_000 });
  // Finché non si risponde l'indirizzo salvato resta quello di prima
  const saved = () => page.evaluate(() => localStorage.getItem("printdesk.printer") ?? "");
  expect(await saved()).not.toContain("192.168.1.40");

  await setScenario(page, "pronta");
  await card.getByRole("button", { name: "Usa il nuovo indirizzo" }).click();
  await expect(zoneWord(page)).toHaveText("Pronta.", { timeout: 5_000 });
  expect(await saved()).toContain("192.168.1.40");
  const hosts = await page.evaluate(() =>
    window.__e2e.calls
      .filter((c) => c.cmd === "printer_status")
      .map((c) => (c.args as { target: { host: string } }).target.host),
  );
  expect(hosts[hosts.length - 1]).toBe("192.168.1.40");
});

test("la stampante cambia indirizzo, rispondo No: resta quello salvato", async ({ page }) => {
  await openApp(page, { scenario: "nuovo-indirizzo", savedStatus: "pronta" });
  const card = page.getByRole("alert", { name: "Nuovo indirizzo" });
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.getByRole("button", { name: "No, lascia stare" }).click();
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("printdesk.printer") ?? "")).not.toContain("192.168.1.40");
});
