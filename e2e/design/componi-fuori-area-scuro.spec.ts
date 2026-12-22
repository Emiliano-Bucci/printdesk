// T8: componi/fuori-area-scuro (design/proposte-ux/componi/fuori-area-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-fuori-area-scuro.png qui accanto (e2e/aiuti/design.ts). Restano fuori la foto, che nella tavola è
// disegnata, con il suo nome, e il foglio, che nella tavola ha un altro ingrandimento.
import { openCompose, placePhoto } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { expect, test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/fuori-area-scuro: l'elemento esce a destra", async ({ page, browser }) => {
  await openCompose(page);
  await placePhoto(page, { left: "69", top: "60" });
  await expect(page.getByRole("alert")).toBeVisible();
  await expectComposeParts(page, browser, "fuori-area-scuro", ["tools", "band", "footer", "tabs", "fields"]);
});
