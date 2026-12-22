# Tavole della contro-proposta

Riferimento per il redesign, confermato il 2026-12-21, con la palette Argilla e pino confermata il 2026-12-22 (`.agents/design-context.md`). Una tavola per file, finestra `.win` di 1120 × 720 (Sistema, Stati e Palette sono tavole di riferimento più alte). Ogni schermata ha la sua tavola chiara e la sua tavola scura (`-scuro` o `-scura`).
Si esportano in PNG con `node scripts/design-snap.mjs <cartella> 1120 720 design/proposte-ux/cp/<slug>.html --con-documenti`; senza `--con-documenti` i documenti di esempio nei fogli non si vedono, come nei riferimenti dei test (`e2e/design/*.png`).

I documenti dentro i fogli sono di esempio. Le due foto stanno in `design/proposte-ux/img/`, ridotte: `lago.jpg` di Ximonic (Simo Räsänen), [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), da [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Sl%C3%B8verfjorden_towards_northeast,_Austv%C3%A5g%C3%B8ya,_Lofoten,_Norway,_2015_September.jpg); `mare.jpg` di Eric Kilby, [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/), da [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:East_Coastal_Cliffs_-_Iceland.jpg). Servono solo alle tavole, non entrano nell'app.

## Modo chiaro

| File | Tavola | Misura |
|---|---|---|
| `cp/sistema.html` | Sistema: colori, testo, componenti | 1120 × 940 |
| `cp/ricerca.html` | Ricerca della stampante, trovate | 1120 × 720 |
| `cp/ricerca-nessuna.html` | Ricerca, nessuna stampante e indirizzo a mano | 1120 × 720 |
| `cp/scrivania.html` | Scrivania | 1120 × 720 |
| `cp/scrivania-stato.html` | Scrivania, riquadro dello stato aperto | 1120 × 720 |
| `cp/scrivania-instampa.html` | Scrivania durante una stampa, riquadro aperto | 1120 × 720 |
| `cp/scrivania-primouso.html` | Scrivania al primo uso, senza recenti | 1120 × 720 |
| `cp/scrivania-trascina.html` | Scrivania mentre si trascina un file | 1120 × 720 |
| `cp/scrivania-cartafinita.html` | Scrivania, carta finita | 1120 × 720 |
| `cp/scrivania-nonrisponde.html` | Scrivania, la stampante non risponde | 1120 × 720 |
| `cp/scrivania-inchiostro.html` | Scrivania, inchiostro in esaurimento | 1120 × 720 |
| `cp/scrivania-ripresa.html` | Scrivania, una stampa da riprendere | 1120 × 720 |
| `cp/scrivania-nuovoindirizzo.html` | Scrivania, la stampante ha cambiato indirizzo | 1120 × 720 |
| `cp/fotocopia.html` | Fotocopia dal vetro | 1120 × 720 |
| `cp/fotocopia-alimentatore.html` | Fotocopia dall'alimentatore vuoto | 1120 × 720 |
| `cp/fotocopia-incorso.html` | Fotocopia in corso | 1120 × 720 |
| `cp/fotocopia-finita.html` | Fotocopia finita | 1120 × 720 |
| `cp/editor.html` | Editor, pannello Stampa | 1120 × 720 |
| `cp/editor-foto.html` | Editor, preset Foto con senza bordi | 1120 × 720 |
| `cp/editor-pagine.html` | Editor, scegliere le pagine e fronte e retro | 1120 × 720 |
| `cp/editor-salva.html` | Editor, pannello Salva | 1120 × 720 |
| `cp/editor-condividi.html` | Editor, pannello Condividi | 1120 × 720 |
| `cp/ritaglio.html` | Ritaglio della pagina | 1120 × 720 |
| `cp/editor-incorso.html` | Editor, stampa in corso | 1120 × 720 |
| `cp/editor-pausa.html` | Editor, stampa in pausa per la carta | 1120 × 720 |
| `cp/editor-girafogli.html` | Editor, fronte e retro: girare i fogli | 1120 × 720 |
| `cp/editor-foglioprova.html` | Editor, foglio di prova del fronte e retro | 1120 × 720 |
| `cp/editor-finita.html` | Editor, stampa finita | 1120 × 720 |
| `cp/editor-nonriuscita.html` | Editor, stampa non riuscita con ripresa | 1120 × 720 |
| `cp/scansione.html` | Scansione pronta, dal vetro | 1120 × 720 |
| `cp/scansione-incorso.html` | Scansione in corso | 1120 × 720 |
| `cp/scansione-piupagine.html` | Scansione con più pagine | 1120 × 720 |
| `cp/scansione-alimentatore.html` | Scansione dall'alimentatore, incompleta | 1120 × 720 |
| `cp/documenti.html` | Documenti, una stampa scelta | 1120 × 720 |
| `cp/documenti-scansione.html` | Documenti, una scansione scelta | 1120 × 720 |
| `cp/documenti-rinomina.html` | Documenti, rinomina con nome già usato | 1120 × 720 |
| `cp/documenti-elimina.html` | Documenti, spostare nel Cestino | 1120 × 720 |
| `cp/documenti-annullabile.html` | Documenti, eliminazione annullabile | 1120 × 720 |
| `cp/documenti-vuoti.html` | Documenti al primo uso | 1120 × 720 |
| `cp/documenti-nessunrisultato.html` | Documenti, ricerca senza risultati | 1120 × 720 |
| `cp/stampante.html` | Stampante, pronta | 1120 × 720 |
| `cp/stampante-pulizia.html` | Stampante, conferma pulizia testine | 1120 × 720 |
| `cp/stampante-puliziaincorso.html` | Stampante, pulizia in corso | 1120 × 720 |
| `cp/stampante-dettagli.html` | Stampante, dettagli tecnici aperti | 1120 × 720 |
| `cp/stampante-riposo.html` | Stampante a riposo | 1120 × 720 |
| `cp/stampante-nonrisponde.html` | Stampante, non risponde: cosa controllare | 1120 × 720 |
| `cp/stati.html` | Stati dei controlli: mouse, pressione, selezione, tastiera, spento | 1120 × 720 |
| `cp/palette.html` | Palette Argilla e pino, scale 50–950 | 1120 × 720 |

## Modo scuro

| File | Tavola | Misura |
|---|---|---|
| `cp/sistema-scuro.html` | Sistema: colori, testo, componenti, modalità scura | 1120 × 940 |
| `cp/ricerca-scuro.html` | Ricerca della stampante, trovate, modalità scura | 1120 × 720 |
| `cp/ricerca-nessuna-scuro.html` | Ricerca, nessuna stampante e indirizzo a mano, modalità scura | 1120 × 720 |
| `cp/scrivania-scura.html` | Scrivania, modalità scura | 1120 × 720 |
| `cp/scrivania-stato-scuro.html` | Scrivania, riquadro dello stato aperto, modalità scura | 1120 × 720 |
| `cp/scrivania-instampa-scuro.html` | Scrivania durante una stampa, riquadro aperto, modalità scura | 1120 × 720 |
| `cp/scrivania-primouso-scuro.html` | Scrivania al primo uso, senza recenti, modalità scura | 1120 × 720 |
| `cp/scrivania-trascina-scuro.html` | Scrivania mentre si trascina un file, modalità scura | 1120 × 720 |
| `cp/scrivania-cartafinita-scuro.html` | Scrivania, carta finita, modalità scura | 1120 × 720 |
| `cp/scrivania-nonrisponde-scuro.html` | Scrivania, la stampante non risponde, modalità scura | 1120 × 720 |
| `cp/scrivania-inchiostro-scuro.html` | Scrivania, inchiostro in esaurimento, modalità scura | 1120 × 720 |
| `cp/scrivania-ripresa-scuro.html` | Scrivania, una stampa da riprendere, modalità scura | 1120 × 720 |
| `cp/scrivania-nuovoindirizzo-scuro.html` | Scrivania, la stampante ha cambiato indirizzo, modalità scura | 1120 × 720 |
| `cp/fotocopia-scuro.html` | Fotocopia dal vetro, modalità scura | 1120 × 720 |
| `cp/fotocopia-alimentatore-scuro.html` | Fotocopia dall'alimentatore vuoto, modalità scura | 1120 × 720 |
| `cp/fotocopia-incorso-scuro.html` | Fotocopia in corso, modalità scura | 1120 × 720 |
| `cp/fotocopia-finita-scuro.html` | Fotocopia finita, modalità scura | 1120 × 720 |
| `cp/editor-scuro.html` | Editor, pannello Stampa, modalità scura | 1120 × 720 |
| `cp/editor-foto-scuro.html` | Editor, preset Foto con senza bordi, modalità scura | 1120 × 720 |
| `cp/editor-pagine-scuro.html` | Editor, scegliere le pagine e fronte e retro, modalità scura | 1120 × 720 |
| `cp/editor-salva-scuro.html` | Editor, pannello Salva, modalità scura | 1120 × 720 |
| `cp/editor-condividi-scuro.html` | Editor, pannello Condividi, modalità scura | 1120 × 720 |
| `cp/ritaglio-scuro.html` | Ritaglio della pagina, modalità scura | 1120 × 720 |
| `cp/editor-incorso-scuro.html` | Editor, stampa in corso, modalità scura | 1120 × 720 |
| `cp/editor-pausa-scuro.html` | Editor, stampa in pausa per la carta, modalità scura | 1120 × 720 |
| `cp/editor-girafogli-scuro.html` | Editor, fronte e retro: girare i fogli, modalità scura | 1120 × 720 |
| `cp/editor-foglioprova-scuro.html` | Editor, foglio di prova del fronte e retro, modalità scura | 1120 × 720 |
| `cp/editor-finita-scuro.html` | Editor, stampa finita, modalità scura | 1120 × 720 |
| `cp/editor-nonriuscita-scuro.html` | Editor, stampa non riuscita con ripresa, modalità scura | 1120 × 720 |
| `cp/scansione-scuro.html` | Scansione pronta, dal vetro, modalità scura | 1120 × 720 |
| `cp/scansione-incorso-scuro.html` | Scansione in corso, modalità scura | 1120 × 720 |
| `cp/scansione-piupagine-scuro.html` | Scansione con più pagine, modalità scura | 1120 × 720 |
| `cp/scansione-alimentatore-scuro.html` | Scansione dall'alimentatore, incompleta, modalità scura | 1120 × 720 |
| `cp/documenti-scuro.html` | Documenti, una stampa scelta, modalità scura | 1120 × 720 |
| `cp/documenti-scansione-scuro.html` | Documenti, una scansione scelta, modalità scura | 1120 × 720 |
| `cp/documenti-rinomina-scuro.html` | Documenti, rinomina con nome già usato, modalità scura | 1120 × 720 |
| `cp/documenti-elimina-scuro.html` | Documenti, spostare nel Cestino, modalità scura | 1120 × 720 |
| `cp/documenti-annullabile-scuro.html` | Documenti, eliminazione annullabile, modalità scura | 1120 × 720 |
| `cp/documenti-vuoti-scuro.html` | Documenti al primo uso, modalità scura | 1120 × 720 |
| `cp/documenti-nessunrisultato-scuro.html` | Documenti, ricerca senza risultati, modalità scura | 1120 × 720 |
| `cp/stampante-scuro.html` | Stampante, pronta, modalità scura | 1120 × 720 |
| `cp/stampante-pulizia-scuro.html` | Stampante, conferma pulizia testine, modalità scura | 1120 × 720 |
| `cp/stampante-puliziaincorso-scuro.html` | Stampante, pulizia in corso, modalità scura | 1120 × 720 |
| `cp/stampante-dettagli-scuro.html` | Stampante, dettagli tecnici aperti, modalità scura | 1120 × 720 |
| `cp/stampante-riposo-scuro.html` | Stampante a riposo, modalità scura | 1120 × 720 |
| `cp/stampante-nonrisponde-scuro.html` | Stampante, non risponde: cosa controllare, modalità scura | 1120 × 720 |
| `cp/stati-scuro.html` | Stati dei controlli: mouse, pressione, selezione, tastiera, spento, modalità scura | 1120 × 720 |
