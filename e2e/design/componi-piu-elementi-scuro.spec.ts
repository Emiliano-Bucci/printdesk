// T14: componi/piu-elementi-scuro (design/proposte-ux/componi/piu-elementi-scuro.html, .win 1120 × 720), con la tolleranza dello
// 0,5%. Riferimento: componi-piu-elementi-scuro.png qui accanto (e2e/aiuti/design.ts). Restano fuori il foglio e la sua riga in
// fondo, che nella tavola sono a metà di un trascinamento (e2e/componi-gesti.spec.ts).
// La barra degli strumenti non si confronta qui: ha in più «Ritaglia» (T18 di docs/plans/ritaglio-foglio.md), che questa
// tavola non ha. La confronta componi-ritagliata-scuro.spec.ts.
import { composePanel, openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { twoSheets } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/piu-elementi-scuro: tre elementi su due fogli, uno scelto", async ({ page, browser }) => {
  await openCompose(page);
  await twoSheets(page, true);
  await composePanel(page).getByRole("button", { name: "Blocca le proporzioni" }).click();
  for (const [label, value] of [["Larghezza", "90"], ["Altezza", "60"], ["Da sinistra", "15"], ["Dall'alto", "112"]]) {
    const input = composePanel(page).getByLabel(new RegExp(`^${label},`));
    await input.fill(value);
    await input.press("Enter");
  }
  await composePanel(page).getByRole("button", { name: "Blocca le proporzioni" }).click();
  await expectComposeParts(page, browser, "piu-elementi-scuro", ["pill", "stripHead", "stripFoot", "tabs", "fields"]);
});
