// Dettagli e manutenzione nella pagina Stampante (maintenance.rs): pagine,
// software, rete, stand-by; pulizia, allineamento e pagina di prova, ognuno
// dopo una conferma che dice quanto inchiostro usa.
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
  await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveText("Pronta");
}

test("i dettagli: pagine, software, cartucce, rete, stand-by", async ({ page }) => {
  await openPrinter(page);
  const main = page.getByRole("main");
  await expect(main).toContainText("Pagine stampate1.284 in tutto");
  await expect(main).toContainText("SoftwareFIRMWARE0001");
  await expect(main.getByText("Nero · cartuccia 302")).toBeVisible();
  await expect(main.getByRole("region", { name: "Collegamento" })).toContainText("ReteWi-Fi di casa");
  await expect(maintenance(page)).toContainText("Stand-by e spegnimentoDopo 15 min · spegni dopo 2 ore");
  for (const name of ["Pulisci le testine", "Allinea le cartucce", "Stampa una pagina di prova"]) {
    await expect(row(page, name)).toBeEnabled();
  }

  // Lo stand-by si cambia dal pannello web
  await page.evaluate(() => (window.__e2e.calls.length = 0));
  await maintenance(page).getByRole("button", { name: "Cambia" }).click();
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
  await expect(result(page)).toContainText("Sta pulendo le testine: ci vuole al massimo 3 minuti.");
  expect(await backend(page, "maintenance")).toEqual(["clean"]);
  for (const name of ["Pulisci le testine", "Allinea le cartucce", "Stampa una pagina di prova"]) {
    await expect(row(page, name)).toBeDisabled();
    await expect(row(page, name)).toContainText("Dopo quella in corso");
  }

  // Tornando sulla pagina si vede ancora
  await goTo(page, "Documenti");
  await goTo(page, "Stampante");
  await expect(result(page)).toContainText("Sta pulendo le testine");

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
  await expect(result(page)).toContainText("Sta stampando la pagina di prova: ci vuole al massimo un minuto.");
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
  await expect(page.getByRole("main").getByText("In risparmio energetico")).toBeVisible();
  await expect(row(page, "Pulisci le testine")).toBeEnabled();
});

test("quello che la stampante non dice è «non disponibile»", async ({ page }) => {
  await openPrinter(page, "dettagli-in-parte");
  await expect(row(page, "Pulisci le testine")).toBeDisabled();
  await expect(row(page, "Pulisci le testine")).toContainText("Non disponibile: c'è nel pannello web");
  await expect(row(page, "Allinea le cartucce")).toBeDisabled();
  await expect(row(page, "Stampa una pagina di prova")).toBeEnabled();
  await expect(page.getByRole("region", { name: "Collegamento" })).toContainText("Retenon disponibile");
  await expect(maintenance(page)).toContainText("Stand-by e spegnimentoNon disponibile da qui");
});

test("senza niente dalla stampante: tutto «non disponibile», la cartuccia resta la 302", async ({ page }) => {
  await openPrinter(page, "dettagli-non-disponibili");
  const main = page.getByRole("main");
  await expect(main).toContainText("Pagine stampatenon disponibile");
  await expect(main).toContainText("Softwarenon disponibile");
  await expect(main.getByText("Nero · cartuccia 302")).toBeVisible();
  for (const name of ["Pulisci le testine", "Allinea le cartucce", "Stampa una pagina di prova"]) {
    await expect(row(page, name)).toBeDisabled();
  }
});
