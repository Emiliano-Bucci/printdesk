// La leggibilità dell'editor (T30/AC4 e T30/AC5), in chiaro e in scuro: un
// test per ogni voce del catalogo (docs/design/catalogo/editor.md) con
// `Task scuro: T30`. Come si misura sta in e2e/aiuti/leggibilita.ts.
//
// Si leggono tutti i testi dell'editor (`main`, con la sua barra del titolo).
// Gli stati dei controlli si misurano dove la voce li cambia: la cornice nella
// sua voce, il pannello Stampa nelle altre.
import type { Page } from "@playwright/test";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { choosePages, expect, makePdf, makePng, openMoreOptions, openPrint, optionSwitch, printButton } from "../fixtures";

const editor = (page: Page) => page.getByRole("main");
const panel = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
const strip = (page: Page) => editor(page).getByRole("region", { name: "Pagine" });

/** relazione.pdf di 3 pagine, pronta da stampare */
async function openRelazione(page: Page) {
  await openPrint(page, { file: { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) } });
  await expect(printButton(page)).toBeEnabled({ timeout: 10_000 });
}

const VOCI: Voce[] = [
  {
    voce: "Cornice: barra, colonna delle pagine e anteprima",
    apri: async (page) => {
      await openRelazione(page);
      await strip(page).getByRole("checkbox", { name: "Stampa la pagina 3" }).uncheck();
      await expect(editor(page).getByText("Foglio 1 di 2, la pagina 3 è esclusa")).toBeVisible();
      return [editor(page).locator("[data-titlebar]"), strip(page), editor(page).getByRole("region", { name: "Anteprima" })];
    },
  },
  {
    voce: "Pannello Stampa, preset Documento",
    apri: [
      async (page) => {
        await openRelazione(page);
        await expect(panel(page).getByRole("button", { name: /^Documento\b/ })).toHaveAttribute("aria-pressed", "true");
        return [panel(page)];
      },
      // Il menu della riga Carta aperto, con Formato e Tipo
      async (page) => {
        await openRelazione(page);
        await openMoreOptions(page);
        return [panel(page).locator("#paper-menu"), panel(page).getByRole("button", { name: /^Carta\b/ })];
      },
    ],
  },
  {
    voce: "Preset Foto con senza bordi",
    apri: async (page) => {
      await openPrint(page, {
        scenario: "foto-senza-bordi",
        file: { name: "foto-mare.png", mimeType: "image/png", buffer: makePng(1600, 1200) },
      });
      await panel(page).getByRole("button", { name: /^Foto\b/ }).click();
      await expect(panel(page).getByRole("button", { name: /^Foto\b/ })).toHaveAttribute("aria-pressed", "true");
      await expect(panel(page).getByRole("button", { name: "Stampa la foto", exact: true })).toBeEnabled({ timeout: 10_000 });
      return [panel(page)];
    },
  },
  {
    voce: "Scegliere le pagine e fronte e retro",
    apri: [
      async (page) => {
        await openRelazione(page);
        await choosePages(page, "1-2");
        // La scelta si ricorda da un giro all'altro: in scuro è già acceso
        const duplex = optionSwitch(page, "Fronte e retro");
        await expect(duplex).toBeEnabled();
        if ((await duplex.getAttribute("aria-checked")) !== "true") await duplex.click();
        await expect(panel(page).getByRole("button", { name: "Stampa i fronti (1° giro)", exact: true })).toBeEnabled();
        return [panel(page)];
      },
      // Una pagina che non c'è: il campo in errore e Stampa spento
      async (page) => {
        await openRelazione(page);
        await choosePages(page, "2-7");
        await expect(printButton(page)).toBeDisabled();
        return [panel(page).getByRole("textbox", { name: "Quali pagine" }), printButton(page)];
      },
    ],
  },
];

provaLeggibilita("editor", VOCI, editor);
