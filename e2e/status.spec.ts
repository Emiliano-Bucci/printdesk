// Lo stato della stampante (la pillola, da T6: `zone` e `zoneWord`) e la
// pagina Stampante, in ogni scenario (la Ricerca della stampante sta in
// ricerca.spec.ts).
import {
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  goTo,
  navItem,
  openApp,
  pill,
  pillPart,
  printTile,
  restartLayoutWatch,
  sections,
  setScenario,
  type ScenarioName,
  test,
  waitForCalls,
  zone,
  zoneWord,
} from "./fixtures";
import { cartridge, printerList, printerTitle, technicalRow } from "./aiuti/stampante";

test("avvio con la stampante salvata: nessuno spostamento finché arrivano i dati", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  // I livelli dell'inchiostro arrivati: le due cartucce piccole della pillola
  await expect(pillPart(page, "cartridge")).toHaveCount(2);
  // Due giri di aggiornamento
  await waitForCalls(page, "printer_status", 2);
  await expectNoLayoutShift(page);
  await expectBackendHealthy(page);
});

// Ogni problema si legge a parole, non solo dal colore. La parola è quella
// della pillola (catalogo, sistema.md, «Le parole della pillola»)
const PROBLEMS = [
  { scenario: "carta-finita", word: "Serve carta", title: "Carta finita" },
  { scenario: "coperchio-aperto", word: "Sportello aperto", title: "Sportello aperto" },
  { scenario: "carta-inceppata", word: "Carta inceppata", title: "Carta inceppata" },
] as const;

for (const p of PROBLEMS) {
  test(`${p.scenario}: avviso a parole`, async ({ page }) => {
    await openApp(page, { scenario: p.scenario });
    await expect(zoneWord(page)).toHaveText(p.word);
    // Il titolo della fascia in cima alla Scrivania
    await expect(page.locator("[data-band] [data-part=title]")).toHaveText(p.title);
    await expect(page.getByText(p.title).first()).toBeVisible();
    await expectNoLayoutShift(page);
  });
}

test("inchiostro basso: avviso che non ferma la stampa", async ({ page }) => {
  await openApp(page, { scenario: "inchiostro-basso" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(page.getByText("Colore quasi finito")).toBeVisible();
  await expect(page.getByText(/12%/).first()).toBeVisible();
  await expectNoLayoutShift(page);
});

test("in stampa da un altro computer", async ({ page }) => {
  await openApp(page, { scenario: "in-stampa" });
  await expect(zoneWord(page)).toHaveText("In stampa");
  await expectNoLayoutShift(page);
});

test("risparmio energetico: l'etichetta c'è già dallo stato salvato, niente si sposta", async ({ page }) => {
  // Il primo stato non sa ancora del risparmio (null): l'etichetta salvata resta
  // Il risparmio energetico, nella pillola, è «A riposo»
  await openApp(page, { scenario: "risparmio-da-leggere", savedStatus: "risparmio-energetico" });
  await expect(zoneWord(page)).toHaveText("A riposo");
  await waitForCalls(page, "printer_status", 2);
  await expect(zoneWord(page)).toHaveText("A riposo");
  await expectNoLayoutShift(page);
  const saved = await page.evaluate(() => Object.values<{ powerSave: boolean }>(JSON.parse(localStorage.getItem("printdesk.statuses")!)).map((s) => s.powerSave));
  expect(saved).toEqual([true]);
});

test("risparmio energetico: quando stampa, l'etichetta sparisce", async ({ page }) => {
  await openApp(page, { scenario: "risparmio-energetico" });
  await expect(zoneWord(page)).toHaveText("A riposo");
  await setScenario(page, "in-stampa");
  await expect(zoneWord(page)).toHaveText("In stampa", { timeout: 5_000 });
  await expect(zone(page).getByText("A riposo")).toHaveCount(0);
});

test("non risponde, poi torna", async ({ page }) => {
  await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
  await expect(zoneWord(page)).toHaveText("Non risponde");
  // Sulla Scrivania la fascia, che dice a parole quale dei due casi è.
  // Niente role="alert": lo annuncia già la parola del blocco. L'ultimo contatto sta nella pillola
  const short = page.getByRole("region", { name: "La stampante non risponde" });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(pill(page)).toContainText(/ultimo contatto/);
  await expect(short.getByRole("button", { name: "Riprova ora" })).toBeEnabled();
  // I riquadri restano cliccabili: il motivo lo dice la pagina dove si arriva
  await expect(printTile(page)).toBeEnabled();
  // Cosa controllare porta alla pagina Stampante, con i passi
  await short.getByRole("button", { name: "Cosa controllare" }).click();
  await expect(navItem(page, "Stampante")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("È accesa?")).toBeVisible();

  // Torna: cambia disposizione (voluto), poi resta ferma
  await setScenario(page, "pronta");
  await expect(zoneWord(page)).toHaveText("Pronta", { timeout: 5_000 });
  // Dopo l'animazione tra le due disposizioni (restartLayoutWatch la aspetta)
  await restartLayoutWatch(page);
  await waitForCalls(page, "printer_status", 2);
  await expectNoLayoutShift(page);
});

test("la stampa si blocca: lo dice, non insiste, e il Riprova chiede subito", async ({ page }) => {
  await openApp(page, { scenario: "stampa-bloccata", savedStatus: "pronta" });
  await expect(zoneWord(page)).toHaveText("Non stampa");
  const short = page.getByRole("region", { name: "La stampante non stampa" });
  await expect(short).toContainText("lo scanner risponde");
  await short.getByRole("button", { name: "Cosa controllare" }).click();
  await expect(navItem(page, "Stampante")).toHaveAttribute("aria-current", "page");
  // Lo stesso titolo della fascia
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
  await expect(zoneWord(page)).toHaveText("Pronta", { timeout: 5_000 });
  await expectBackendHealthy(page);
});

test("la carta finisce mentre guardo lo stato: cambia schermata, poi resta ferma", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await setScenario(page, "carta-finita");
  await expect(zoneWord(page)).toHaveText("Serve carta", { timeout: 3_000 });
  await expect(page.locator("[data-band] [data-part=title]")).toHaveText("Carta finita");
  await restartLayoutWatch(page);
  await waitForCalls(page, "printer_status", 2);
  await expectNoLayoutShift(page);
});

// Senza uno stato salvato la prima lettura non sa che parola avrà: la pillola
// (prima il blocco di stato) ha comunque la sua misura fissa, e un avviso non la cambia.
test("prima lettura senza stato salvato, con un avviso: la pillola non cambia misura", async ({ page }) => {
  await openApp(page, { scenario: "carta-finita", savedStatus: false });
  await expect(zoneWord(page)).toHaveText("Serve carta");
  const sizes = await page.evaluate(() => window.__layout.zone);
  expect(sizes).toHaveLength(1);
});

// Lo stato della stampante, da T6 la pillola al posto del blocco di stato
// (grande sulla Scrivania, piccolo altrove): stessa parola e stessa misura
// sulla Scrivania e nelle altre pagine, in ogni stato, e lo stato sempre
// scritto (il colore del pallino aiuta, ma da solo non dice niente). Il
// risparmio energetico è la parola «A riposo»; «Cambia stampante» sta nella
// pagina Stampante (catalogo, sistema.md, «Cosa sparisce»)
/** inks: le cartucce piccole nella pillola (senza risposta i livelli non sono di adesso) */
const BLOCKS: { scenario: ScenarioName; word: string; saved?: ScenarioName; inks: number }[] = [
  { scenario: "pronta", word: "Pronta", inks: 2 },
  { scenario: "carta-finita", word: "Serve carta", inks: 2 },
  { scenario: "coperchio-aperto", word: "Sportello aperto", inks: 2 },
  { scenario: "carta-inceppata", word: "Carta inceppata", inks: 2 },
  { scenario: "inchiostro-basso", word: "Pronta", inks: 2 },
  { scenario: "in-stampa", word: "In stampa", inks: 2 },
  { scenario: "non-risponde", word: "Non risponde", saved: "pronta", inks: 0 },
  { scenario: "stampa-bloccata", word: "Non stampa", saved: "pronta", inks: 0 },
  { scenario: "risparmio-energetico", word: "A riposo", inks: 2 },
];

for (const b of BLOCKS) {
  test(`stato nella pillola, sulla Scrivania e nelle altre pagine: ${b.scenario}`, async ({ page }) => {
    await openApp(page, { scenario: b.scenario, savedStatus: b.saved ?? true });
    await expect(zoneWord(page)).toHaveText(b.word);
    await expect(pillPart(page, "cartridge")).toHaveCount(b.inks);
    const size = await zone(page).boundingBox();
    expect(size).not.toBeNull();
    const name = await zone(page).getAttribute("aria-label");

    for (const place of ["Documenti", "Stampante"] as const) {
      await goTo(page, place);
      await expect(zoneWord(page)).toHaveText(b.word);
      await expect(zone(page)).toHaveAttribute("aria-label", name!);
      await expect(pillPart(page, "cartridge")).toHaveCount(b.inks);
      const there = (await zone(page).boundingBox())!;
      expect({ width: there.width, height: there.height }).toEqual({ width: size!.width, height: size!.height });
      // Nessun blocco di stato nella barra laterale
      await expect(page.getByRole("region", { name: "Stato della stampante" })).toHaveCount(0);
    }
  });
}

test("Scrivania con il coperchio aperto: la fascia dell'avviso sopra i riquadri, senza pulsante (basta chiudere)", async ({ page }) => {
  await openApp(page, { scenario: "coperchio-aperto" });
  await expect(zoneWord(page)).toHaveText("Sportello aperto");
  const card = page.getByRole("main").getByRole("alert");
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Cosa facciamo oggi?" })).toHaveCount(0);
  // I riquadri restano cliccabili, e sotto la fascia
  const tile = printTile(page);
  await expect(tile).toBeEnabled();
  expect((await tile.boundingBox())!.y).toBeGreaterThan((await card.boundingBox())!.y);
});

test("Scrivania con la carta inceppata: Fatto, controlla chiede subito lo stato", async ({ page }) => {
  await openApp(page, { scenario: "carta-inceppata" });
  await expect(zoneWord(page)).toHaveText("Carta inceppata");
  const card = page.getByRole("main").getByRole("alert");
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("button", { name: "Fatto, controlla" })).toBeEnabled();

  const before = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length);
  await card.getByRole("button", { name: "Fatto, controlla" }).click();
  await expect.poll(() => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length)).toBeGreaterThan(before);
});

test("Pannello web apre l'indirizzo della stampante nel browser", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Stampante");
  // T20: la riga richiudibile «Dettagli tecnici» dell'elenco Collegamento
  await technicalRow(page).click();
  await page.evaluate(() => (window.__e2e.calls.length = 0));
  await page.getByRole("button", { name: "Pannello web", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "plugin:opener|open_url").map((c) => (c.args as { url: string }).url)))
    .toEqual(["http://192.168.1.20/"]);
});

test("pagina Stampante: stato, cartucce, collegamento; dettagli tecnici chiusi", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Stampante");
  await expect(sections(page).getByRole("button", { name: "Stampante" })).toHaveAttribute("aria-current", "page");
  const main = page.getByRole("main");
  // T20 (tavola cp/stampante.html): lo stato è il titolo della testata, le cartucce grandi
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  await expect(cartridge(page, "Nero", 80)).toBeVisible();
  // "Cambia stampante" una volta sola: nella riga Collegamento (il blocco di stato non c'è più)
  await expect(page.getByRole("button", { name: "Cambia stampante" })).toHaveCount(1);
  await expect(main.getByRole("button", { name: "Cambia stampante" })).toHaveCount(1);
  const link = printerList(page, "Collegamento");
  await expect(link).toContainText("192.168.1.20");
  await expect(link).toContainText("adesso");

  // Chiusi di partenza: si aprono con un clic
  await expect(link.getByText("Stato IPP", { exact: true })).toBeHidden();
  await technicalRow(page).click();
  await expect(link.getByText("Stato IPP", { exact: true })).toBeVisible();
  await expect(link).toContainText("idle");
  await expect(link.getByRole("button", { name: "Aggiorna ora" })).toBeVisible();
  await expectBackendHealthy(page);
});

test("la stampante cambia indirizzo: chiede prima di usare quello nuovo", async ({ page }) => {
  await openApp(page, { scenario: "nuovo-indirizzo", savedStatus: "pronta" });
  await expect(zoneWord(page)).toHaveText("Non risponde");
  const card = page.getByRole("alert", { name: "Nuovo indirizzo" });
  await expect(card).toContainText("192.168.1.40", { timeout: 10_000 });
  // Finché non si risponde l'indirizzo salvato resta quello di prima
  const saved = () => page.evaluate(() => localStorage.getItem("printdesk.printer") ?? "");
  expect(await saved()).not.toContain("192.168.1.40");

  await setScenario(page, "pronta");
  await card.getByRole("button", { name: "Usa il nuovo indirizzo" }).click();
  await expect(zoneWord(page)).toHaveText("Pronta", { timeout: 5_000 });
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
