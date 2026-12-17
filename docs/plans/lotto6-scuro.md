# Lotto 6b · Il modo scuro

Il task del modo scuro, staccato da `docs/plans/lotto6.md` (dove era T7) perché deve coprire anche le schermate del lotto 4. Parte da `main` quando i lotti 4 e 6 ci sono entrambi. Il contesto completo, con i contrasti già noti e le regole sui file comuni, è in `docs/plans/lotto6.md`.

## Task
- [ ] T1 — Il modo scuro | tipo: form | file: panda.config.ts, src/index.css, src/ui.tsx, src/lib/theme.test.ts, e2e/dark.spec.ts | dipende da: -
  - AC1: QUANDO il Mac è in modo scuro (`colorScheme: "dark"`) e si apre la Scrivania IL SISTEMA DEVE avere, come colori calcolati: `body` con sfondo `#0F213D` e testo `#EAF1FA`; la barra laterale con sfondo `#0D2445` e le voci con testo `#EEF3FA`, `#C3D3EA` o `#A9BEDC`; nessun elemento visibile con sfondo `#FFFFFF` o `#E8F0F9` e nessun testo visibile di colore `#12305C` o `#4A6488`, fuori dagli elementi con le classi `bg_paper` e `bg_onPrimary` e dai loro discendenti → verifica: e2e `scuro-scrivania`
  - AC2: QUANDO il Mac è in modo scuro e si apre Documenti con una scansione scelta IL SISTEMA DEVE rispettare le stesse condizioni di AC1 → verifica: e2e `scuro-documenti`
  - AC3: QUANDO il Mac è in modo scuro e si apre la pagina Stampante IL SISTEMA DEVE rispettare le condizioni di AC1, con la sezione "La stampante" a sfondo `#172E52` → verifica: e2e `scuro-stampante`
  - AC4: QUANDO il Mac è in modo scuro e l'editor è aperto sulla scheda Salva IL SISTEMA DEVE rispettare le condizioni di AC1, con il pannello `aside` "Pannello" a sfondo `#172E52` e il foglio dell'anteprima a sfondo `#FFFFFF` → verifica: e2e `scuro-editor-salva`
  - AC5: QUANDO il Mac è in modo scuro e il ritaglio è aperto IL SISTEMA DEVE rispettare le condizioni di AC1 → verifica: e2e `scuro-ritaglio`
  - AC6: QUANDO il Mac passa da chiaro a scuro con un documento aperto nell'editor IL SISTEMA DEVE cambiare i colori subito (sfondo di `body` da `#E8F0F9` a `#0F213D`), senza ricaricare la pagina, con lo stesso documento aperto → verifica: e2e `scuro-segue-il-sistema`
  - INV1: in modo chiaro e in modo scuro `text` e `muted` hanno un contrasto di almeno 4,5:1 su `zone` e su `card`, ed `error` su `card` → verifica: unit `contrasto dei colori`
  - INV2: in modo chiaro tutti gli screenshot esistenti passano senza aggiornarli → verifica: e2e `schermate`
  - La condizione `dark` di `panda.config.ts` passa da `[data-theme=dark] &` a `@media (prefers-color-scheme: dark)`, e `globalCss` dà a `html` `colorScheme: "light dark"`, per campi e barre di scorrimento in modo scuro. In modo chiaro i controlli nativi restano come oggi: lo dice INV2.
  - Si correggono solo i valori `_dark` dei token; i valori chiari non cambiano. Un componente si tocca solo se usa un colore fuori dai token, e va nel report.
  - Contrasto, con i valori di oggi: in chiaro le coppie passano già (`muted` su `zone` 5,26:1, `error` su `card` 5,55:1, `muted` su `card` 6,05:1, `text` sopra 11:1); in scuro anche (`muted` su `card` 6,63:1, la più bassa). Se una correzione scura le abbassa sotto 4,5:1, si cambia solo il token `_dark`. Il test unit importa la configurazione di `panda.config.ts` e calcola il contrasto WCAG di ogni coppia, nei due modi.
  - Le classi `bg_paper` e `bg_onPrimary` sono quelle che Panda genera per `bg: "paper"` (il foglio, bianco anche al buio) e `bg: "onPrimary"` (la manopola degli interruttori).
  - Oltre agli AC, `e2e/dark.spec.ts` ha un test di regressione con gli screenshot `scrivania-scuro`, `documenti-scuro`, `stampante-scuro`, `editor-salva-scuro` e `ritaglio-scuro`, che non è un criterio. I riferimenti li genera l'implementer con `pnpm exec playwright test e2e/dark.spec.ts --update-snapshots` quando gli AC sono verdi, con i dati fissi e le maschere dell'ora di `e2e/screens.spec.ts`.
  - T7 parte dopo l'integrazione del lotto 4 (vedi il contesto). Non c'è un artboard scuro: gli screenshot scuri si guardano a mano nel confronto finale fra design e app.
  - screenshot toccati: nessuno
  - test modificabili: e2e/__screenshots__/**/dark.spec.ts/*-scuro.png


## Autorizzazioni
- commit su branch: sì
- push branch claude/lotto6-scuro: sì
- PR / merge / release: chiedi a fine piano

## Domande aperte
- Non ci sono artboard del modo scuro: il task è `form`, con AC misurabili sui colori calcolati.
- Il branch `claude/lotto6-scuro` si crea da `main` alla partenza della run, a lotti 4 e 6 integrati.
