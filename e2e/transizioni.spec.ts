// T41: ogni controllo acceso cambia i suoi colori, fondi e bordi con una
// transizione (AC1), e i colori di arrivo restano quelli della tavola Stati
// (INV1). La misura sta in e2e/aiuti/transizioni.ts, le schermate in
// e2e/aiuti/tappe.ts: una prova per schermata, con tutte le mancanze insieme.
import { attesiDalCatalogo, differenze, radice, TEMI } from "./aiuti/stati";
import { apriTappa, cambiaTema, TAPPE } from "./aiuti/tappe";
import { senzaTransizione } from "./aiuti/transizioni";
import { expect, settle, test } from "./fixtures";

// Le regole che danno le transizioni sono le stesse in ogni motore
test.skip(({ browserName }) => browserName !== "chromium", "le transizioni si misurano su chromium");

test.describe("transizioni: ogni controllo", () => {
  for (const tappa of TAPPE) {
    test(tappa.nome, async ({ page }) => {
      test.setTimeout(120_000);
      page.setDefaultTimeout(10_000);
      const dove = await apriTappa(page, tappa);
      const mancano = new Set<string>();
      const coperti = new Set<string>();
      // In chiaro e in scuro: certi controlli cambiano cose diverse al buio. Il
      // cambio di tema è dal vivo, lo stato della schermata resta
      for (const tema of TEMI) {
        await cambiaTema(page, tema);
        const m = await senzaTransizione(page, dove);
        const provati = `controlli provati in «${tappa.nome}»: senza, la prova non misura niente`;
        if (tappa.senzaControlli) expect(m.provati + m.coperti.length, `«${tappa.nome}» non ha controlli`).toBe(0);
        else expect(m.provati, provati).toBeGreaterThan(0);
        test.info().annotations.push({ type: "controlli", description: `${tema}: ${m.provati} provati, ${m.coperti.length} coperti` });
        for (const c of m.coperti) if (!tappa.coperti?.test(c)) coperti.add(c);
        for (const p of m.problemi) mancano.add(`${p.controllo} | ${p.elemento} | ${p.proprieta} | ${p.difetto} | ${p.classi}`);
      }
      expect.soft([...coperti], `controlli che il mouse non raggiunge e non sono fra gli attesi di «${tappa.nome}»`).toEqual([]);
      expect([...mancano], `controlli senza transizione in «${tappa.nome}»`).toEqual([]);
    });
  }
});

test("transizioni: colori degli stati", async ({ page }) => {
  test.setTimeout(120_000);
  const righe = attesiDalCatalogo().filter((a) => ["sopra", "premuto", "fuoco"].includes(a.stato));
  const problemi: string[] = [];
  for (const tema of TEMI) {
    await page.emulateMedia({ colorScheme: tema });
    // Con le transizioni dell'app, a differenza di e2e/stati.spec.ts
    await page.goto("/?controlli");
    await expect(radice(page)).toBeVisible({ timeout: 10_000 });
    for (const riga of righe) {
      problemi.push(...(await differenze(page, tema, riga, settle)));
    }
  }
  expect(problemi, "i colori di arrivo come nella tavola Stati").toEqual([]);
});
