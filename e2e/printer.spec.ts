// Dettagli e manutenzione nella pagina Stampante (maintenance.rs): pagine,
// software, rete, stand-by; pulizia, allineamento e pagina di prova, ognuno
// dopo una conferma che dice quanto inchiostro usa. In fondo i casi di T20:
// la pagina come le tavole cp/stampante*.html (e2e/aiuti/stampante.ts, gli
// scenari di src/e2e/scenarios/cp-stampante.ts).
import type { Page } from "@playwright/test";
import {
  backend,
  expect,
  expectBackendHealthy,
  goTo,
  holdJobs,
  makePdf,
  openApp,
  openPrint,
  printButton,
  printTile,
  scanButton,
  sentPages,
  statusLine,
  test,
  openPrinterFromPill,
  zoneWord,
  type ScenarioName,
} from "./fixtures";
import {
  buyCartridges,
  cartridge,
  findAgain,
  maintenanceRow,
  openPrinterPage,
  printerList,
  printerMain,
  printerTitle,
  shownOpacity,
  technicalRow,
} from "./aiuti/stampante";

const maintenance = (page: Page) => page.getByRole("main").getByRole("region", { name: "Manutenzione" });
// La riga ha anche la spiegazione sotto: "Pulisci le testine Se escono…", non il pulsante della conferma
const row = (page: Page, name: string) => maintenance(page).getByRole("button", { name: new RegExp(`^${name} .`) });
const confirm = (page: Page) => maintenance(page).getByRole("group", { name: /^Conferma/ });
const result = (page: Page) => maintenance(page).getByRole("status");

async function openPrinter(page: Page, scenario: ScenarioName = "stampante-dettagli") {
  await openApp(page, { scenario });
  // La prima lettura è arrivata: negli scenari in risparmio energetico la pillola dice «A riposo»
  await expect(zoneWord(page)).not.toHaveText("Un attimo");
  // Dal riquadro della pillola (T6: il blocco di stato non c'è più)
  await openPrinterFromPill(page);
  // Il titolo dello stato (T20): «A riposo» negli scenari in risparmio energetico
  await expect(page.getByRole("main").getByRole("heading", { name: /^(Pronta|A riposo)$/ })).toBeVisible();
}

test("i dettagli: pagine, software, cartucce, rete, stand-by", async ({ page }) => {
  await openPrinter(page);
  // T20: la riga Collegamento, la riga Energia e i dettagli tecnici richiudibili
  await expect(printerList(page, "Collegamento")).toContainText("Wi-Fi di casa, 192.168.1.20");
  await expect(printerList(page, "Energia")).toContainText("Va a riposo dopo 15 minuti, si spegne dopo 2 ore");
  await expect(buyCartridges(page)).toBeVisible();
  await technicalRow(page).click();
  await expect(printerList(page, "Collegamento")).toContainText("1.284");
  await expect(printerList(page, "Collegamento")).toContainText("FIRMWARE0001");
  for (const name of ["Pulisci le testine", "Allinea le cartucce", "Stampa una pagina di prova"]) {
    await expect(row(page, name)).toBeEnabled();
  }

  // Lo stand-by si cambia dal pannello web
  await page.evaluate(() => (window.__e2e.calls.length = 0));
  await printerList(page, "Energia").getByRole("button", { name: /^Cambia/ }).click();
  await expect
    .poll(() => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "plugin:opener|open_url").map((c) => (c.args as { url: string }).url)))
    .toEqual(["http://192.168.1.20/"]);
  await expectBackendHealthy(page);
});

test("pulizia: prima la conferma con l'inchiostro, poi in corso, e gli altri aspettano", async ({ page }) => {
  await openPrinter(page, "pulizia-in-corso");

  // La conferma si chiude senza mandare niente
  await row(page, "Pulisci le testine").click();
  await expect(row(page, "Pulisci le testine")).toHaveAttribute("aria-expanded", "true");
  await expect(confirm(page)).toContainText("Usa un po' d'inchiostro di tutte e due le cartucce");
  await confirm(page).getByRole("button", { name: "Annulla" }).click();
  await expect(confirm(page)).toHaveCount(0);
  await row(page, "Pulisci le testine").click();
  await page.keyboard.press("Escape");
  await expect(confirm(page)).toHaveCount(0);
  expect(await backend(page, "maintenance")).toEqual([]);

  await row(page, "Pulisci le testine").click();
  await confirm(page).getByRole("button", { name: "Pulisci le testine" }).click();
  // T21: l'avanzamento sta nella riga della pulizia, le altre aspettano
  await expect(maintenanceRow(page, "Pulisci le testine")).toContainText("In corso: al massimo 3 minuti");
  expect(await backend(page, "maintenance")).toEqual(["clean"]);
  await expect(row(page, "Pulisci le testine")).toBeDisabled();
  for (const name of ["Allinea le cartucce", "Stampa una pagina di prova"] as const) {
    await expect(row(page, name)).toBeDisabled();
    await expect(maintenanceRow(page, name)).toContainText("Dopo la pulizia in corso");
  }

  // Tornando sulla pagina si vede ancora
  await goTo(page, "Documenti");
  await goTo(page, "Stampante");
  await expect(maintenanceRow(page, "Pulisci le testine")).toContainText("In corso: al massimo 3 minuti");

  // Intanto la scansione aspetta, e dice perché: nel pannello dell'editor in modalità scansione
  await goTo(page, "Scansione");
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  await scanButton(page).click();
  await expect(statusLine(page)).toHaveText("La stampante sta facendo la manutenzione: la scansione può partire quando ha finito.");
  await expectBackendHealthy(page);
});

test("la conferma da tastiera: il focus torna sempre sulla riga", async ({ page }) => {
  await openPrinter(page, "pulizia-in-corso");
  const clean = row(page, "Pulisci le testine");
  await clean.focus();
  await page.keyboard.press("Enter");
  await expect(clean).toHaveAttribute("aria-controls", (await confirm(page).getAttribute("id"))!);
  const go = confirm(page).getByRole("button", { name: "Pulisci le testine" });
  await expect(go).toHaveAccessibleDescription(/^Usa un po' d'inchiostro/);

  // In WebKit (macOS) Tab non passa ai pulsanti: il focus a mano
  await go.focus();
  await expect(go).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm(page)).toHaveCount(0);
  await expect(clean).toBeFocused();
  await expect(clean).not.toHaveAttribute("aria-controls");

  await page.keyboard.press("Enter");
  await confirm(page).getByRole("button", { name: "Annulla" }).click();
  await expect(clean).toBeFocused();

  // Partito, la riga è spenta ma resta raggiungibile, con il focus
  await page.keyboard.press("Enter");
  await go.click();
  await expect(result(page)).toContainText("Sta pulendo le testine");
  await expect(clean).toBeFocused();
  await expect(clean).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await expect(confirm(page)).toHaveCount(0);
  expect(await backend(page, "maintenance")).toEqual(["clean"]);
});

test("stampa durante la pulizia: la stampa aspetta che finisca, poi parte da sola", async ({ page }) => {
  await openPrinter(page);
  await page.evaluate(() => (window.__e2e.maintenanceBusyMs = 3_000));
  await row(page, "Pulisci le testine").click();
  await confirm(page).getByRole("button", { name: "Pulisci le testine" }).click();
  await expect(result(page)).toContainText("Le stampe aspettano che finisca, la scansione si fa dopo.");

  await goTo(page, "Scrivania");
  const chooser = page.waitForEvent("filechooser");
  await printTile(page).click();
  await (await chooser).setFiles({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
  await printButton(page).click();
  await expect(page.getByText("La stampante sta finendo un altro lavoro: riprovo da solo").first()).toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
  expect(await sentPages(page)).toHaveLength(3);
  await expectBackendHealthy(page);
});

test("durante una stampa i comandi sono spenti, e dicono perché", async ({ page }) => {
  await openPrint(page, { scenario: "stampante-dettagli" });
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(page.getByText(/^0 di 3 fogli stampati · pagina 1/)).toBeVisible({ timeout: 10_000 });
  await goTo(page, "Stampante");
  for (const name of ["Pulisci le testine", "Allinea le cartucce", "Stampa una pagina di prova"]) {
    await expect(row(page, name)).toBeDisabled();
    await expect(row(page, name)).toContainText("Non durante una stampa");
  }
  await row(page, "Pulisci le testine").click({ force: true });
  await expect(confirm(page)).toHaveCount(0);
  await holdJobs(page, false);
  await expect(row(page, "Pulisci le testine")).toBeEnabled({ timeout: 15_000 });
  expect(await backend(page, "maintenance")).toEqual([]);
  await expectBackendHealthy(page);
});

test("passato il suo tempo, la stampante torna libera", async ({ page }) => {
  await openPrinter(page);
  await page.evaluate(() => (window.__e2e.maintenanceBusyMs = 1_500));
  await row(page, "Stampa una pagina di prova").click();
  await expect(confirm(page)).toContainText("usa poco inchiostro");
  await confirm(page).getByRole("button", { name: "Stampa la prova" }).click();
  await expect(maintenanceRow(page, "Stampa una pagina di prova")).toContainText("al massimo un minuto");
  await expect(result(page)).toContainText("Dovrebbe aver finito", { timeout: 5_000 });
  await expect(row(page, "Pulisci le testine")).toBeEnabled();
  await result(page).getByRole("button", { name: "Chiudi" }).click();
  await expect(maintenance(page).getByText("Dovrebbe aver finito")).toHaveCount(0);
  expect(await backend(page, "maintenance")).toEqual(["test-page"]);
});

for (const [scenario, text] of [
  ["pulizia-rifiutata", "La stampante ha rifiutato la pulizia delle testine: puoi provare dal pannello web."],
  ["stampante-occupata", "La stampante è occupata: riprova tra poco."],
] as const) {
  test(`${scenario}: lo dice, e si può riprovare`, async ({ page }) => {
    await openPrinter(page, scenario);
    await row(page, "Pulisci le testine").click();
    await confirm(page).getByRole("button", { name: "Pulisci le testine" }).click();
    await expect(result(page)).toHaveText(`${text}Chiudi`);
    await expect(row(page, "Pulisci le testine")).toBeEnabled();
    expect(await backend(page, "maintenance")).toEqual([]);
  });
}

test("senza risposta: forse è partita, e la stampante resta prenotata", async ({ page }) => {
  await openPrinter(page, "pulizia-senza-risposta");
  await row(page, "Allinea le cartucce").click();
  await expect(confirm(page)).toContainText("usa poco inchiostro");
  await confirm(page).getByRole("button", { name: "Allinea le cartucce" }).click();
  await expect(result(page)).toContainText("La stampante non ha risposto: l'allineamento delle cartucce potrebbe essere partito lo stesso.");
  await expect(row(page, "Pulisci le testine")).toBeDisabled();
});

test("senza risposta, fino alla fine del suo tempo la scansione aspetta; poi la stampante torna libera", async ({ page }) => {
  await page.clock.install();
  await openPrinter(page, "pulizia-senza-risposta");
  await row(page, "Allinea le cartucce").click();
  await confirm(page).getByRole("button", { name: "Allinea le cartucce" }).click();
  await expect(result(page)).toContainText("potrebbe essere partito lo stesso");

  await goTo(page, "Scansione");
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  await scanButton(page).click();
  await expect(statusLine(page)).toHaveText("La stampante sta facendo la manutenzione: la scansione può partire quando ha finito.");

  await goTo(page, "Stampante");
  await page.clock.fastForward(151_000);
  await expect(result(page)).toContainText("Se è partito, dovrebbe aver finito: guarda se è uscito un foglio dalla stampante.");
  await expect(row(page, "Pulisci le testine")).toBeEnabled();
  expect(await backend(page, "maintenance")).toEqual([]);
});

test("una scansione lasciata a metà nell'editor si ferma: tornati sulla pagina Stampante i comandi sono accesi", async ({ page }) => {
  // Da T6 si scansiona solo nell'editor in modalità scansione, e lasciarlo ferma la scansione
  await openApp(page, { scenario: "stampante-dettagli" });
  await goTo(page, "Scansione");
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  await holdJobs(page, true);
  await scanButton(page).click();
  // La parola della pillola (T6: lo stato è nella pillola)
  await expect(zoneWord(page)).toHaveText("In scansione");
  await goTo(page, "Stampante");
  await expect.poll(() => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "cancel_scan").length)).toBe(1);
  await holdJobs(page, false);
  for (const name of ["Pulisci le testine", "Allinea le cartucce", "Stampa una pagina di prova"]) {
    await expect(row(page, name)).toBeEnabled({ timeout: 5_000 });
    await expect(row(page, name)).not.toContainText("Non durante una scansione");
  }
  await expectBackendHealthy(page);
});

test("in risparmio energetico i comandi ci sono: la stampante si sveglia da sola", async ({ page }) => {
  await openPrinter(page, "risparmio-energetico");
  // T20: il titolo «A riposo» al posto di «In risparmio energetico»
  await expect(printerTitle(page, "A riposo")).toBeVisible();
  await expect(row(page, "Pulisci le testine")).toBeEnabled();
});

// T20 (catalogo, stampante.md, «Dettagli in parte o non disponibili»): le
// righe che la stampante non dice non si mostrano
test("quello che la stampante non dice non si mostra", async ({ page }) => {
  await openPrinter(page, "dettagli-in-parte");
  await expect(row(page, "Pulisci le testine")).toBeDisabled();
  await expect(row(page, "Pulisci le testine")).toContainText("Non disponibile: c'è nel pannello web");
  await expect(row(page, "Allinea le cartucce")).toBeDisabled();
  await expect(row(page, "Stampa una pagina di prova")).toBeEnabled();
  const main = page.getByRole("main");
  await expect(printerList(page, "Collegamento")).toContainText("192.168.1.20");
  await expect(printerList(page, "Collegamento")).not.toContainText("Wi-Fi di casa");
  await expect(main.getByText("Stand-by e spegnimento")).toHaveCount(0);
  await expect(main.getByText("Non disponibile da qui")).toHaveCount(0);
});

test("senza niente dalla stampante: le righe non ci sono, la cartuccia resta la 302", async ({ page }) => {
  await openPrinter(page, "dettagli-non-disponibili");
  const main = page.getByRole("main");
  await technicalRow(page).click();
  await expect(technicalRow(page)).toHaveAttribute("aria-expanded", "true");
  await expect(main.getByText("Pagine stampate", { exact: true })).toHaveCount(0);
  await expect(main.getByText("non disponibile", { exact: true })).toHaveCount(0);
  await expect(buyCartridges(page)).toBeVisible();
  for (const name of ["Pulisci le testine", "Allinea le cartucce", "Stampa una pagina di prova"]) {
    await expect(row(page, name)).toBeDisabled();
  }
});

// ——— T20: la pagina Stampante delle tavole cp/stampante*.html ———

// T20/AC1
test("stampante: stato e inchiostro", async ({ page }) => {
  await openPrinterPage(page, "stampante-colore-basso");
  const main = printerMain(page);
  // A sinistra il modello e lo stato come titolo, con la frase
  await expect(main.getByText(/^(HP )?OfficeJet 3830( series)?$/).first()).toBeVisible();
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  await expect(main.getByText("Carta A4 nel vassoio, sportelli chiusi.", { exact: true })).toBeVisible();

  // Le cartucce grandi (la tavola: 92 × 150 px), con percentuale, parola e pagine stimate
  for (const [ink, level] of [
    ["Nero", 80],
    ["Colore", 12],
  ] as const) {
    await expect(cartridge(page, ink, level)).toBeVisible();
    expect((await cartridge(page, ink, level).boundingBox())!.height, `la cartuccia ${ink} è grande`).toBeGreaterThanOrEqual(140);
    await expect(main.getByText(`${level}%`, { exact: true })).toBeVisible();
    await expect(main.getByText(ink, { exact: true })).toBeVisible();
  }
  // Il nero, sopra la linea del 20%: le pagine stimate; il colore, sotto: «In esaurimento»
  await expect(main.getByText(/^circa \d+ pagine$/)).toHaveCount(1);
  await expect(main.getByText("In esaurimento", { exact: true })).toBeVisible();
  await expect(
    main.getByText("La linea tratteggiata è il 20%: lì ti avvisiamo. Le pagine sono una stima sulla resa delle cartucce HP 302.", { exact: true }),
  ).toBeVisible();
  await expect(buyCartridges(page)).toBeVisible();

  // Tutto questo sta a sinistra degli elenchi
  const title = (await printerTitle(page, "Pronta").boundingBox())!;
  const black = (await cartridge(page, "Nero", 80).boundingBox())!;
  const lists = (await printerList(page, "Manutenzione").boundingBox())!;
  expect(title.x + title.width, "il titolo sta a sinistra degli elenchi").toBeLessThanOrEqual(lists.x);
  expect(black.x + black.width, "le cartucce stanno a sinistra degli elenchi").toBeLessThanOrEqual(lists.x);
  // La pagina Stampante di prima non c'è più
  await expect(main.getByText("In risparmio energetico")).toHaveCount(0);
  await expect(main.getByRole("region", { name: "La stampante", exact: true })).toHaveCount(0);
});

// T20/AC2
test("stampante: elenchi", async ({ page }) => {
  await openPrinterPage(page, "stampante-colore-basso");
  const main = printerMain(page);
  const names = ["Manutenzione", "Energia", "Collegamento", "Dalle altre app"] as const;
  for (const name of names) {
    await expect(main.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(printerList(page, name)).toBeVisible();
  }
  // A destra della testata, uno sotto l'altro nell'ordine della tavola
  const title = (await printerTitle(page, "Pronta").boundingBox())!;
  let above = -1;
  for (const name of names) {
    const box = (await printerList(page, name).boundingBox())!;
    expect(box.x, `${name} sta a destra`).toBeGreaterThanOrEqual(title.x + title.width);
    expect(box.y, `${name} sta sotto l'elenco prima`).toBeGreaterThan(above);
    above = box.y;
  }

  const care = printerList(page, "Manutenzione");
  for (const name of ["Pulisci le testine", "Allinea le cartucce", "Stampa una pagina di prova"]) await expect(care).toContainText(name);

  const power = printerList(page, "Energia");
  await expect(power.getByText("Stand-by e spegnimento", { exact: true })).toBeVisible();
  await expect(power.getByText("Va a riposo dopo 15 minuti, si spegne dopo 2 ore", { exact: true })).toBeVisible();
  await expect(power.getByRole("button", { name: /^Cambia/ })).toBeVisible();

  const link = printerList(page, "Collegamento");
  await expect(link.getByText("Wi-Fi di casa, 192.168.1.20", { exact: true })).toBeVisible();
  await expect(link.getByText("Ultimo contatto adesso", { exact: true })).toBeVisible();
  await expect(link.getByRole("button", { name: "Cambia stampante", exact: true })).toBeEnabled();
  // «Cambia stampante» una volta sola in tutta la finestra
  await expect(page.getByRole("button", { name: "Cambia stampante" })).toHaveCount(1);
  // Dettagli tecnici: una riga chiusa, con il sottotitolo
  await expect(technicalRow(page)).toBeVisible();
  await expect(technicalRow(page)).toHaveAttribute("aria-expanded", "false");
  await expect(link.getByText("Modello, firmware, pagine stampate", { exact: true })).toBeVisible();
  await expect(link.getByText("Stato IPP", { exact: true })).toBeHidden();
  await expect(link.getByRole("button", { name: "Aggiorna ora" })).toBeHidden();

  const apps = printerList(page, "Dalle altre app");
  await expect(apps.getByText("Stampa con PrintDesk", { exact: true })).toBeVisible();
  await expect(apps.getByText("Aggiunge PrintDesk al menu PDF della finestra di stampa del Mac", { exact: true })).toBeVisible();
  await expect(apps.getByRole("button", { name: /^Aggiungi\b/ })).toBeEnabled();
});

// T20/AC3
test("stampante: dettagli tecnici", async ({ page }) => {
  await openPrinterPage(page, "stampante-colore-basso");
  const link = printerList(page, "Collegamento");
  await technicalRow(page).click();
  await expect(technicalRow(page)).toHaveAttribute("aria-expanded", "true");
  await expect(link.getByText("Modello", { exact: true })).toBeVisible();
  await expect(link.getByText(/OfficeJet 3830.*firmware FIRMWARE0001/)).toBeVisible();
  await expect(link.getByText("Pagine stampate", { exact: true })).toBeVisible();
  await expect(link.getByText("1.284", { exact: true })).toBeVisible();
  await expect(link.getByText("Stato IPP", { exact: true })).toBeVisible();
  await expect(link.getByText(/^idle\b/)).toBeVisible();
  await expect(link.getByRole("button", { name: "Aggiorna ora", exact: true })).toBeEnabled();
  await expect(link.getByRole("button", { name: "Pannello web", exact: true })).toBeEnabled();

  // Aggiorna ora chiede subito lo stato; Pannello web apre l'indirizzo della stampante
  const before = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length);
  await link.getByRole("button", { name: "Aggiorna ora", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length)).toBeGreaterThan(before);
  await page.evaluate(() => (window.__e2e.calls.length = 0));
  await link.getByRole("button", { name: "Pannello web", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "plugin:opener|open_url").map((c) => (c.args as { url: string }).url)))
    .toEqual(["http://192.168.1.20/"]);

  // Si richiude con un altro clic
  await technicalRow(page).click();
  await expect(technicalRow(page)).toHaveAttribute("aria-expanded", "false");
  await expect(link.getByText("Stato IPP", { exact: true })).toBeHidden();
});

// T20/AC4
test("stampante: a riposo", async ({ page }) => {
  await openPrinterPage(page, "stampante-a-riposo");
  const main = printerMain(page);
  await expect(printerTitle(page, "A riposo")).toBeVisible();
  await expect(main.getByText("Si sveglia da sola alla prossima stampa: ci mette qualche secondo in più.", { exact: true })).toBeVisible();
  await expect(main.getByText("In risparmio energetico")).toHaveCount(0);
  await expect(printerTitle(page, "Pronta")).toHaveCount(0);
  // Le cartucce e gli elenchi restano come «Pronta»
  await expect(cartridge(page, "Nero", 80)).toBeVisible();
  await expect(printerList(page, "Manutenzione")).toBeVisible();
});

// T20/AC5
test("stampante: non risponde", async ({ page }) => {
  await openPrinterPage(page, "stampante-non-risponde", { savedStatus: "stampante-colore-basso" });
  const main = printerMain(page);
  await expect(printerTitle(page, "Non risponde")).toBeVisible();

  // A destra, al posto degli elenchi
  const panel = findAgain(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Proviamo a ritrovarla", exact: true })).toBeVisible();
  const checks = panel.getByRole("listitem");
  await expect(checks).toHaveCount(3);
  await expect(checks.nth(0)).toContainText("È accesa?");
  await expect(checks.nth(1)).toContainText(/È sul Wi.Fi\?/);
  await expect(checks.nth(2)).toContainText("È sulla stessa rete del Mac?");
  // Sotto i controlli, nella stessa colonna: i pulsanti, l'indirizzo a mano e il dettaglio tecnico
  const retry = main.getByRole("button", { name: "Riprova ora", exact: true });
  const search = main.getByRole("button", { name: "Cerca di nuovo in rete", exact: true });
  const address = main.getByRole("textbox");
  const connect = main.getByRole("button", { name: "Collega", exact: true });
  const technical = main.getByText(/^Dettaglio tecnico: connessione rifiutata da 192\.168\.1\.42:8080/);
  await expect(retry).toBeEnabled();
  await expect(search).toBeEnabled();
  await expect(address).toBeVisible();
  await expect(connect).toBeVisible();
  await expect(technical).toBeVisible();
  const title = (await printerTitle(page, "Non risponde").boundingBox())!;
  for (const [what, part] of [
    ["Proviamo a ritrovarla", panel],
    ["Riprova ora", retry],
    ["Cerca di nuovo in rete", search],
    ["il campo dell'indirizzo", address],
    ["Collega", connect],
    ["il dettaglio tecnico", technical],
  ] as const) {
    expect((await part.boundingBox())!.x, `${what} sta a destra`).toBeGreaterThanOrEqual(title.x + title.width);
  }
  await expect(printerList(page, "Manutenzione")).toHaveCount(0);

  // Le cartucce dell'ultimo stato letto, a metà opacità
  await expect(cartridge(page, "Nero", 80)).toBeVisible();
  const faded = await shownOpacity(cartridge(page, "Nero", 80));
  expect(faded, "le cartucce sono sbiadite").toBeGreaterThanOrEqual(0.4);
  expect(faded, "le cartucce sono sbiadite").toBeLessThanOrEqual(0.6);
  await expect(main.getByText("80%", { exact: true })).toBeVisible();

  // Riprova ora chiede subito lo stato
  const before = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length);
  await retry.click();
  await expect.poll(() => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length)).toBeGreaterThan(before);
});
