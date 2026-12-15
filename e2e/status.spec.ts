// Ricerca della stampante e schermata di stato, in ogni scenario.
import {
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  openApp,
  restartLayoutWatch,
  setScenario,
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
  await expect(page.getByRole("heading", { name: "Cosa stampiamo oggi?" })).toBeVisible();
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
  await expect(page.getByText("Aggiornato alle")).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "Proviamo a ritrovarla" })).toBeVisible();
  await expect(page.getByText(/Ultimo contatto/)).toBeVisible();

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
  await expect(page.getByRole("heading", { name: "La stampa si è bloccata" })).toBeVisible();
  const card = page.getByRole("alert", { name: "La stampa si è bloccata" });
  await expect(card).toContainText("Non serve staccare il cavo.");
  await expect(card.getByRole("button", { name: "Scansiona" })).toBeVisible();
  // Niente ricerca in rete: la stampante è accesa e allo stesso indirizzo
  await expect(page.getByRole("heading", { name: "Proviamo a ritrovarla" })).toHaveCount(0);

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

// Senza uno stato salvato la prima lettura non sa quale disposizione avrà:
// si parte larghi ("Un attimo.") e un avviso stringe la zona. Succede solo la
// prima volta, appena scelta una stampante che ha già un problema.
test("prima lettura senza stato salvato, con un avviso: la zona si stringe una volta", async ({ page }) => {
  await openApp(page, { scenario: "carta-finita", savedStatus: false });
  await expect(zoneWord(page)).toHaveText("Serve carta.");
  const sizes = await page.evaluate(() => window.__layout.zone);
  expect(sizes).toEqual(["500×720", "340×720"]);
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
