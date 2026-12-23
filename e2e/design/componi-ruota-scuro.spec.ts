// T14: componi/ruota-scuro (design/proposte-ux/componi/ruota-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-ruota-scuro.png qui accanto (e2e/aiuti/design.ts). Restano fuori il foglio, che nella tavola ha un
// altro ingrandimento, e il suggerimento in fondo, che c'è solo mentre si gira (e2e/componi-gesti.spec.ts).
// La barra degli strumenti non si confronta qui: ha in più «Ritaglia» (T18 di docs/plans/ritaglio-foglio.md), che questa
// tavola non ha. La confronta componi-ritagliata-scuro.spec.ts.
import { composePanel, openCompose, placePhoto } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/ruota-scuro: un elemento girato di 12°", async ({ page, browser }) => {
  await openCompose(page);
  await placePhoto(page, { left: "30", top: "60" });
  // La rotazione due volte: per prima, perché il posto dipende da lei, e in fondo, perché nella tavola ha il fuoco
  for (const [label, value] of [["Larghezza", "120"], ["Rotazione", "12"], ["Da sinistra", "45"], ["Dall'alto", "90"], ["Rotazione", "12"]]) {
    const input = composePanel(page).getByLabel(new RegExp(`^${label},`));
    await input.fill(value);
    await input.press("Enter");
  }
  await expectComposeParts(page, browser, "ruota-scuro", ["pill", "stripHead", "stripFoot", "tabs", "fields"], { focused: true });
});
