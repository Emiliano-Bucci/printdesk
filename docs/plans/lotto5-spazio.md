# Lotto 5 · Spazio delle stampe e pulizia automatica

Questo piano copre il pezzo rinviato del lotto 5 (`docs/plans/lotto5.md`, «Restano fuori»; `design/proposte-ux/PIANO-LOTTI.md`, lotto 5, «Spazio occupato»): quanto occupano le copie delle stampe e la scelta `Tieni le stampe per…`, che le pulisce da sola. È anche la prova d'uso di flow 1.0.1 dai comandi.

**Cosa c'è già in `main`:**
- le stampe archiviate in `stampe/<id>/` (copia del file, `impostazioni.json`, `miniatura.jpg`), con `kind: "print"` nell'indice;
- `Archive::delete`, che per una stampa toglie tutta la cartella, l'anteprima e la voce d'indice (`src-tauri/src/archive.rs`);
- la pagina Documenti con l'elenco, i filtri e la riga dei messaggi (`MessageLine`) in fondo all'elenco.

**Decisioni di questo piano:**
- Le scansioni non si toccano mai: la pulizia guarda solo le voci con `kind: "print"`.
- «Più vecchia di N giorni» vuol dire `created_at < now - N × 86.400.000` ms: una stampa di N giorni esatti resta.
- La scelta si salva nell'interfaccia (`localStorage`, chiave `printdesk.keepPrints`), come le altre preferenze di `src/lib/storage.ts`. Predefinita: «Sempre».
- La pulizia parte all'apertura dell'app, prima della prima lettura dell'elenco, e quando l'utente cambia la scelta. Non chiede conferma, come in PIANO-LOTTI.

## Task
- [x] T1 — Archivio: spazio delle stampe e pulizia (Rust) | tipo: form | file: src-tauri/src/archive.rs, src-tauri/src/archive/usage.rs, src-tauri/src/archive/usage_tests.rs, src-tauri/src/commands/archive.rs, src-tauri/src/lib.rs | dipende da: -
  - AC1: QUANDO `archive_usage` viene chiamato su un archivio con 2 stampe e 1 scansione IL SISTEMA DEVE restituire `{ bytes, prints: 2 }` con `bytes` uguale alla somma delle dimensioni dei file regolari dentro le due cartelle `stampe/<id>/` (copia, `impostazioni.json`, `miniatura.jpg`), senza i file della scansione → verifica: test `usage_conta_solo_le_stampe`
  - AC2: QUANDO `archive_usage` viene chiamato su un archivio vuoto o senza stampe IL SISTEMA DEVE restituire `{ bytes: 0, prints: 0 }` → verifica: test `usage_senza_stampe`
  - AC3: QUANDO `prune_prints(30)` viene chiamato con stampe di 10, 30 e 45 giorni IL SISTEMA DEVE togliere solo quella di 45 giorni (cartella `stampe/<id>/`, anteprima e voce d'indice), lasciare le altre due e restituire `{ removed: 1, bytes }` con `bytes` uguale a quanto occupava la cartella tolta → verifica: test `prune_toglie_solo_le_stampe_vecchie`
  - AC4: QUANDO `prune_prints(30)` viene chiamato con scansioni più vecchie di 30 giorni IL SISTEMA DEVE lasciare le scansioni, file e voci d'indice, com'erano → verifica: test `prune_non_tocca_le_scansioni`
  - AC5: DOPO CHE `prune_prints` ha tolto delle stampe, QUANDO l'archivio viene riaperto e `list_documents` viene chiamato IL SISTEMA DEVE restituire l'elenco senza le stampe tolte → verifica: test `prune_resta_dopo_la_riapertura`
  - AC6: SE `older_than_days` vale 0 o più di 36500 IL SISTEMA DEVE restituire l'errore `invalid-days` e lasciare l'archivio com'era → verifica: test `prune_giorni_non_validi`
  - AC7: SE dentro una cartella `stampe/<id>/` c'è un collegamento simbolico IL SISTEMA DEVE escluderlo dal conto di `archive_usage` e, con `prune_prints`, togliere solo il collegamento e mai il file a cui punta → verifica: test `usage_e_prune_non_seguono_i_link`
  - Modulo nuovo `src-tauri/src/archive/usage.rs` con `impl Archive { fn usage(&self) -> Result<ArchiveUsage, ArchiveError>; fn prune_prints(&self, older_than_days: u32, now_ms: u64) -> Result<PruneResult, ArchiveError> }`. Test in `src-tauri/src/archive/usage_tests.rs` con `archive::testing::temp_dir`, dichiarati in `archive.rs` con `mod usage;` e `#[cfg(test)] mod usage_tests;`, accanto a `prints` e `prints_tests`.
  - `ArchiveUsage { bytes: u64, prints: u32 }` e `PruneResult { removed: u32, bytes: u64 }`, con `#[serde(rename_all = "camelCase")]`.
  - `prune_prints` passa da `entries()` sotto il `lock` dell'archivio e toglie le cartelle come fa `delete` per una stampa (`print_dir`, `remove_preview`), poi scrive l'indice una volta sola. Il codice comune con `delete` si estrae in una funzione, senza cambiare il comportamento di `delete`.
  - Il conto dei byte legge i metadati con `symlink_metadata`: i collegamenti simbolici non si seguono e non si contano.
  - Anche `usage` prende il `lock` dell'archivio e passa da `entries()`; un file sparito durante il conto (`NotFound`) vale 0 byte e non è un errore.
  - Le stampe non vengono ritrovate da `recover::adopt_orphans` (adotta solo scansioni): la pulizia guarda soltanto voci d'indice con la loro data di archiviazione.
  - Errore nuovo `ArchiveError::InvalidDays`, con `kind()` uguale a `invalid-days` e messaggio "Numero di giorni non valido".
  - Comandi nuovi in `src-tauri/src/commands/archive.rs`: `archive_usage()` e `prune_prints(older_than_days: u32)`, che passa `crate::printer::now_ms()`. Si registrano in `src-tauri/src/lib.rs` accanto a `list_documents`.
  - screenshot toccati: nessuno
- [ ] T2 — Documenti: riga dello spazio e `Tieni le stampe per…` | tipo: form | file: src/api/archive.ts, src/lib/storage.ts, src/lib/documents.ts, src/lib/useArchive.ts, src/screens/DocumentsScreen.tsx, src/e2e/mockBackend.ts, src/e2e/scenarios/archive.ts, e2e/documents-space.spec.ts | dipende da: T1
  - AC1: QUANDO Documenti si apre con lo scenario `documenti-spazio` IL SISTEMA DEVE mostrare in fondo all'elenco «Le copie delle stampe occupano 3 MB» → verifica: e2e `spazio-occupato`
  - AC2: QUANDO l'utente sceglie «30 giorni» in `Tieni le stampe per…` IL SISTEMA DEVE chiamare `prune_prints` con `olderThanDays: 30`, togliere dall'elenco le stampe più vecchie di 30 giorni, lasciare le scansioni e le stampe recenti, aggiornare la riga dello spazio e salvare 30 in `printdesk.keepPrints` → verifica: e2e `pulizia-alla-scelta`
  - AC3: QUANDO l'app si apre con 90 salvato in `printdesk.keepPrints` IL SISTEMA DEVE chiamare `prune_prints` con `olderThanDays: 90` prima della prima chiamata a `list_documents`, e la stampa di 100 giorni dello scenario non deve comparire in Documenti → verifica: e2e `pulizia-all-apertura`
  - AC4: QUANDO l'app si apre senza una scelta salvata IL SISTEMA DEVE mostrare «Sempre» come scelta di `Tieni le stampe per…` e non chiamare mai `prune_prints` → verifica: e2e `sempre-non-pulisce`
  - AC5: SE `prune_prints` fallisce IL SISTEMA DEVE mostrare nella riga dei messaggi (`MessageLine`, ruolo `status`) un testo che inizia con «Non ho tolto le stampe vecchie» e lasciare l'elenco com'era → verifica: e2e `pulizia-errore`
  - AC6: MENTRE `prune_prints` è in corso IL SISTEMA DEVE tenere spenta la scelta `Tieni le stampe per…` → verifica: e2e `scelta-spenta-durante-la-pulizia`
  - AC7: SE `archive_usage` fallisce IL SISTEMA DEVE togliere la riga dello spazio e lasciare la scelta `Tieni le stampe per…` usabile, senza messaggi d'errore → verifica: e2e `spazio-errore`
  - AC8: QUANDO `printdesk.keepPrints` contiene un valore diverso da 30 o 90 (assente, testo, 0, 45, JSON rotto) IL SISTEMA DEVE leggerlo come «Sempre» → verifica: unit `keepPrints-valori-non-validi`
  - AC9: QUANDO si scrive il testo dello spazio IL SISTEMA DEVE dare «Nessuna copia di stampa salvata» con 0 stampe, «Le copie delle stampe occupano meno di 1 MB» sotto 1 MB, e altrimenti i MB interi arrotondati (1 MB = 1.048.576 byte) con il punto ogni tre cifre (1.048.575 byte → «meno di 1 MB», 1.048.576 → «1 MB», 1.572.864 → «2 MB», 1.293.942.784 → «1.234 MB») → verifica: unit `testo-dello-spazio`
  - AC10: QUANDO l'utente sceglie «Sempre» dopo «30 giorni» IL SISTEMA DEVE togliere `printdesk.keepPrints` senza chiamare `prune_prints`, e dopo un ricaricamento della pagina con «90 giorni» salvato la scelta deve mostrare «90 giorni» → verifica: e2e `scelta-sempre-e-riavvio`
  - API in `src/api/archive.ts`: `archiveUsage()` → `{ bytes, prints }` e `prunePrints(olderThanDays)` → `{ removed, bytes }`, con `invoke("prune_prints", { olderThanDays })`.
  - Preferenza in `src/lib/storage.ts`: `loadKeepPrints(): 30 | 90 | null` (null = «Sempre») e `saveKeepPrints(days)`, con la chiave `printdesk.keepPrints`. Test unit in `src/lib/storage.test.ts`.
  - Il punto delle migliaia si mette a mano: `Intl.NumberFormat("it-IT")` non raggruppa i numeri di 4 cifre.
  - Il testo dello spazio è una funzione pura `usageText(usage)` in `src/lib/documents.ts`, con il test unit in `src/lib/documents.test.ts`.
  - `useArchive` alla prima lettura legge `loadKeepPrints()`: se c'è un numero di giorni, chiama prima `prunePrints` e poi `listDocuments`; se la pulizia fallisce, l'elenco si legge lo stesso e il messaggio di AC5 va nella riga dei messaggi. `ArchiveState` riceve `keepPrints`, `setKeepPrints(days)` (salva, pulisce, rilegge l'elenco) e `pruning: boolean`.
  - In `DocumentsScreen` la riga dello spazio e la scelta stanno in fondo all'elenco, sopra `MessageLine`, e anche nello stato vuoto «Ancora nessun documento.», così dopo una pulizia che svuota l'elenco si può tornare a «Sempre». La scelta è un `<select>` con etichetta `Tieni le stampe per…` e le voci «30 giorni», «90 giorni», «Sempre». La riga dello spazio si rilegge con `archive_usage` a ogni cambio dell'elenco.
  - La riga dello spazio è un `<p>` senza ruolo `status` né `alert` e senza `aria-live`: `e2e/documents-open.spec.ts` e `e2e/archive.spec.ts` cercano l'unico `status` dentro `main`, che resta `MessageLine`.
  - Aspetto: testo di 13px con il colore `muted` come le intestazioni dei giorni; la riga sta su una linea, testo a sinistra e scelta a destra.
  - Finto backend: `archive_usage` somma i `bytes` delle stampe dello scenario; `prune_prints` toglie le stampe con `createdAt` più vecchio di `olderThanDays` giorni rispetto a `Date.now()` (l'ora fissa dei test) e registra le chiamate in ordine insieme a `list_documents`, così AC3 controlla l'ordine. Lo scenario riceve le opzioni per far fallire `prune_prints` o `archive_usage` e per tenere `prune_prints` in sospeso.
  - Scenario nuovo `documenti-spazio` in `src/e2e/scenarios/archive.ts`: stampe di 10, 45 e 100 giorni, da 1 MB ciascuna, e una scansione di 200 giorni.
  - `e2e/documents-space.spec.ts` è una spec nuova. La preferenza salvata prima dell'avvio (AC3, AC10) si mette con `page.addInitScript` nella spec, prima di aprire la pagina. `list_documents` la chiama solo `useArchive`.
  - Il finto backend risponde ad `archive_usage` e `prune_prints` in **tutti** gli scenari: `expectBackendHealthy` in `e2e/fixtures.ts` fa fallire ogni spec che manda un comando sconosciuto. Negli scenari esistenti `archive_usage` somma i `bytes` delle loro stampe.
  - Le spec esistenti che visitano Documenti (`e2e/screens.spec.ts`, `e2e/dark.spec.ts`, `e2e/design/T1.spec.ts`, `e2e/design/T4.spec.ts`, `e2e/documents*.spec.ts` e le altre) restano invariate. Cambiano solo gli screenshot `documenti*.png` di `screens.spec.ts` e `dark.spec.ts`, compreso `documenti-vuoti.png` (chromium e webkit) per la scelta nello stato vuoto: si rigenerano. I confronti di design T1 e T4 ritagliano la barra in alto e il pannello a destra, e la riga sta in fondo all'elenco.
  - test modificabili: src/e2e/**, e2e/fixtures.ts, src/lib/storage.test.ts, src/lib/documents.test.ts, e2e/__screenshots__/**/documenti*.png

## Autorizzazioni
- commit su branch: sì
- push branch claude/lotto5-spazio: no
- PR / merge / release: chiedi a fine piano

## Dopo la run, sulla stampante vera (manuale)
- Stampa due file, poi scegli «30 giorni»: le stampe di oggi restano, la riga dello spazio cambia solo con stampe vecchie.

## Rischi noti
- La pulizia si fida dell'orologio del Mac: con una data nel futuro, una scelta da 30 giorni toglie anche stampe recenti. La cancellazione non si annulla. Le scansioni non si toccano mai.

## Domande aperte (il worker sceglie un default e prosegue)
- T1, MAJOR (revisore): nessuna difesa contro un orologio del Mac sbagliato. Default: rischio accettato e scritto in «Rischi noti».
- T2, MINOR (revisore): 8 file tra interfaccia e finto backend, al limite. Default: un solo task.
- T2: la pulizia alla scelta parte senza una conferma. Default: nessuna conferma, come in PIANO-LOTTI.
- T2 è un `form` e non un `ui` con il confronto di design: la riga non c'è nell'artboard `08-documenti` e i dati dell'e2e non sono quelli dell'artboard. L'aspetto sta in una nota del task.
