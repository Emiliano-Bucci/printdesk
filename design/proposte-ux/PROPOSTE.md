# PrintDesk · proposte per schermate e funzioni

Il punto di partenza è quello che hai detto tu: la divisione delle schermate non convince, e mancano il ritaglio, l'anteprima e la stampa di una scansione. Qui trovi:

- le **decisioni** che hai preso il 15 dicembre e come le ho messe nei mockup;
- le funzioni che mancano, con quanto costano;
- la **proposta grafica finale**, schermata per schermata, in ordine di percorso;
- come cambiano le tappe del piano;
- le scelte, ormai fatte.

Il piano di lavoro a lotti, che parte da queste decisioni, è in `PIANO-LOTTI.md`.

**Come guardarlo.** Apri `index.html` in questa cartella: è la galleria di tutti i mockup, e ogni immagine apre il suo file HTML. Le schermate finali sono in `screenshot/finale/`. I mockup sono disegni statici: i pulsanti non fanno niente.

---

## In breve

- Oggi l'app è divisa per **funzione della stampante**: Stato, Stampa, Scansione, Archivio. Chi la usa invece pensa a un **foglio**: "stampo questo", "copio questo", "ristampo quello di ieri". Per questo un documento non passa da una sezione all'altra: una scansione non si stampa, un file non si vede prima di stamparlo, l'archivio è un elenco di nomi.
- La direzione scelta è la **B, "Scrivania e documento al centro"**, con la barra laterale della A. Le sezioni diventano tre: Scrivania, Documenti e Stampante. Tutto quello che si apre (un file, una scansione, un documento dell'archivio, un PDF condiviso da un'altra app) finisce in **un solo editor**, con le pagine, l'anteprima vera, gli strumenti (ritaglia, ruota, raddrizza) e tre uscite: **Stampa · Salva · Condividi**.
- Anteprima, ritaglio e rotazione si fanno quasi tutte nell'interfaccia: pdfjs per leggere i PDF c'è già. Dal lato della stampante e di Rust servono poche cose nuove e piccole. La più importante è un comando che legga un documento dell'archivio per poterlo stampare.

---

## Decisioni (15 dicembre 2026)

Hai scelto così, e i mockup della B sono stati rifatti di conseguenza:

1. **Direzione B**, "Scrivania e documento al centro": un solo editor con Stampa · Salva · Condividi. La navigazione però è quella della A, una **barra laterale verticale**.
2. **Stato della stampante sempre in fondo alla barra laterale**, in piccolo ("Pronta" e i due inchiostri). Sulla Scrivania si vede anche grande.
3. **La Fotocopia stampa subito.** "Fammela vedere prima" si può accendere e fa passare la copia dall'editor.
4. **Le stampe compaiono in Documenti**, con una copia del file e le impostazioni usate.
5. **Le voci si chiamano Scrivania · Documenti · Stampante.**
6. **Ritaglio automatico**: i bordi si trovano all'apertura e si confermano con Applica.

### Come ho messo la barra laterale

- **Larghezza 232 px, piena, sul blu di Prussia con i cerchi.**
  - È la stessa della A, e sotto i 240 px "Documenti" con il conteggio sta su una riga.
  - Lascia al contenuto 888 px, quanto basta per tre riquadri affiancati sulla Scrivania e cinque colonne di miniature in Documenti.
  - Il blu che nella versione di prima occupava la colonna di sinistra resta dov'era: chi la usava ritrova lo stato nello stesso punto.
- **Nella barra solo tre voci, nessuna azione.**
  - "Stampa un file", "Fotocopia" e "Scansiona" stanno nei riquadri della Scrivania. Ripeterli nella barra raddoppierebbe i pulsanti senza togliere un passaggio.
  - ⌘O e il trascinamento di un file funzionano da qualunque pagina.
  - Accanto a Documenti c'è il numero dei documenti.
- **Lo stato è un blocco solo, in fondo alla barra.**
  - Fuori dalla Scrivania è piccolo: nome della stampante, "Pronta." a 30 px e i due inchiostri. Quando serve compare un'etichetta, per esempio **"Risparmio energetico"** con la luna (`08-documenti`), che arriva dal lavoro sul canale LEDM della HP.
  - Sulla Scrivania lo **stesso blocco cresce**: parola a 46 px, una riga di dettaglio ("Carta A4, sportelli chiusi."), inchiostri più grandi e "Dettagli e manutenzione" che porta a Stampante (`01-scrivania`).
  - Ho scelto di farlo crescere invece di ripeterlo: due "Pronta." nella stessa schermata, uno piccolo e uno grande, direbbero la stessa cosa due volte. **Se invece volevi lo stato grande nel contenuto della Scrivania, come oggi, e la barra sempre piccola, si cambia facilmente**: si vede come `09-stampante`, dove la scheda grande sta nel contenuto.
  - Lo stato non si affida mai solo al colore: c'è sempre la parola, e quando c'è un problema anche il punto arancio.
- **Nell'editor la barra si stringe a una colonna di icone di 84 px** (`02`, `03`, `04`, `05`, `07`).
  - L'editor ha bisogno di spazio: pagine 148 px, anteprima, pannello 340 px. Con la barra piena all'anteprima resterebbero meno di 400 px.
  - Le tre voci restano, con il nome sotto l'icona, quindi si torna alla Scrivania o ai Documenti con un clic. Nessuna è accesa: l'editor non è un posto, è il documento aperto.
  - In fondo resta lo stato, ridotto: il punto, la parola ("Pronta", "Serve carta", "Scansione in corso") e due barrette per Nero e Colore.
  - In alto, al posto della barra blu di prima, c'è un'intestazione bianca con il nome del documento e **Chiudi**. Lo stato non è più ripetuto lì, perché sta già nella colonna.
- **Sul telefono le schede restano in basso** (`10-telefono`). Una barra laterale su 390 px di larghezza ruba metà schermo, e le schede in basso sono quello che chi usa iPhone e Android si aspetta. Le voci sono le stesse tre, con gli stessi nomi.

---

## 1. Le funzioni che mancano

Costo: **S** = qualche giorno o meno, **M** = una settimana circa, **L** = di più. "Sotto" vuol dire Rust, protocollo o permessi di sistema.

| Funzione | A cosa serve | Costo | Cosa serve sotto |
|---|---|---|---|
| Anteprima di PDF e foto, pagina per pagina, sul foglio | Vedere prima che cosa esce | S | Niente: pdfjs disegna già le pagine per stamparle |
| Adatta al foglio / Dimensioni reali / Riempi | Foto e scansioni che non hanno la misura del foglio | S | Niente: è come si disegna la pagina prima di mandarla |
| Ritaglia, ruota di 90°, raddrizza | Scansioni storte, foto da sistemare | M | Niente: si fa su canvas nell'interfaccia |
| Rileva i bordi del foglio da solo | Il ritaglio è già pronto quando apri la scansione | M | Niente di nuovo, ma va scritto e provato su scansioni vere |
| Stampare una scansione o un documento dell'archivio | Ristampa in due clic | S | **Un comando Rust nuovo** che legga il file dell'archivio |
| Scegliere, escludere e riordinare le pagine | Stampare solo le pagine utili | S | Niente: la stampa va già pagina per pagina |
| Fotocopia | Scansione e stampa in un colpo | S–M | Niente di nuovo: riusa scansione e stampa una dopo l'altra (la stampante non fa le due cose insieme) |
| Più pagine dal vetro in un solo PDF | Contratti, moduli | M | Tenere da parte le pagine e scrivere il PDF alla fine: si riusa lo scrittore PDF che c'è già |
| Unire documenti in un PDF | Mettere insieme due scansioni | S–M | S se si uniscono scansioni (le immagini ci sono già). M per i PDF importati, che vanno ridisegnati pagina per pagina |
| Miniature, ricerca, filtri, rinomina in Documenti | Ritrovare le cose | S | Le miniature ci sono già (`scan_preview`); rinomina: un comando Rust piccolo |
| Le stampe in Documenti (Ristampa) | Ristampare senza cercare il file | M | Salvare una copia o un riferimento del file e le impostazioni usate. **Deciso**: una copia del file e le impostazioni (vedi Decisioni e `08-documenti`) |
| Trascinare un file nella finestra | Il modo più veloce per stampare | S | Niente di nuovo: Tauri lo dà già |
| Trascinare un documento fuori, verso Mail o il Finder | Usare una scansione altrove | M | Un plugin di trascinamento |
| Condividi (Mail, Messaggi, AirDrop) | Mandare una scansione | M | Un plugin per il foglio di condivisione del Mac; su telefono è la tappa 6/7 |
| Inchiostro nel riepilogo di stampa | Accorgersi dell'inchiostro basso prima di stampare | S | Niente: i livelli ci sono già |
| Stand-by e stampante spenta detti chiaramente | Capire perché non risponde | — | Ci sta lavorando un'altra sessione; qui decidiamo solo dove si vede |

---

## 2. La proposta grafica finale

Tre posti e un editor. Si passa da un posto all'altro con la barra laterale (vedi le Decisioni in cima); nell'editor la barra si stringe a icone. Le immagini sono in `screenshot/finale/`, numerate nell'ordine in cui si incontrano usando l'app.

1. **Scrivania** (`01-scrivania.png`):
   - a sinistra, la barra laterale con lo stato della stampante in grande e gli inchiostri, nello stesso punto della versione di prima;
   - a destra, tre azioni (Stampa un file, Fotocopia, Scansiona) e i documenti recenti. Su una stampa compaiono **Ristampa così** e **Modifica**;
   - qualunque file trascinato nella finestra si apre pronto da stampare.
2. **Editor, pronto da stampare** (`02-editor-stampa.png`). Ci arrivano un file, una scansione appena fatta, un documento, o un PDF da un'altra app:
   - a sinistra la barra a icone, con lo stato ridotto in fondo ("Pronta" e due barrette per gli inchiostri); in alto il nome del documento e Chiudi;
   - poi le pagine: si escludono, si riordinano, se ne aggiungono da file o dal vetro;
   - al centro la pagina com'è sul foglio, con Ritaglia, Ruota e Adatta / Reale / Riempi;
   - a destra **Stampa · Salva · Condividi**: le opzioni della stampa e un pulsante che dice quante pagine stampa.
3. **Altre opzioni aperte** (`03-altre-opzioni.png`). È la tappa 3 dentro l'editor:
   - copie, colore e carta si chiudono in una riga di riepilogo;
   - **Pagine**: Tutte oppure Scegli, con un campo come "1-3, 5". Togliere una pagina dalla colonna di sinistra aggiorna il campo, e viceversa;
   - **Qualità**: Bozza, Normale, Alta;
   - **Fronte e retro** guidato: la 3833 non lo fa da sola, quindi si stampa in due giri e l'app spiega come rimettere i fogli. Il pulsante dice "Stampa i fronti (1° giro)";
   - **Senza bordi**: solo su carta fotografica, spento e spiegato con buste e Legal;
   - le copie di un documento di più pagine escono già in ordine (1-2, 1-2), perché l'app manda le pagine una per una.
4. **Stampa in corso, serve carta** (`04-stampa-avviso.png`):
   - la stampa resta nell'editor, con le pagine già stampate segnate;
   - "Serve carta" arriva con i passi da fare e Riprendi;
   - lo stato in fondo alla colonna diventa arancio e lo dice a parole ("Serve carta").
5. **Ritaglio di una scansione** (`05-ritaglio.png`). È una modalità dell'editor:
   - i bordi del foglio sono già trovati e il foglio è già raddrizzato, e una riga lo dice ("raddrizzati di 2,2°");
   - si scelgono le proporzioni (Libero, A4, 10×15, 1:1), si ruota di 90°, si raddrizza di qualche grado;
   - poi Applica.
6. **Fotocopia** (`06-fotocopia.png`):
   - un foglio sopra la Scrivania, con Vetro o Alimentatore, Copie e Colore;
   - "Fai 2 copie" stampa subito; "Fammela vedere prima", spento di partenza, fa passare la copia dall'editor.
7. **Più pagine dal vetro** (`07-scansione-piu-pagine.png`):
   - la scansione si fa dentro l'editor, e ogni pagina si aggiunge alla striscia;
   - "Un'altra pagina" scansiona la successiva dal vetro, "Fatto" salva un PDF solo.
8. **Documenti** (`08-documenti.png`):
   - scansioni e stampe insieme, con le miniature, la ricerca, i filtri (Tutti, Scansioni, Stampe) e i giorni; una stampa fatta in più copie lo segna sulla miniatura;
   - scelta una stampa, a destra si vede che cosa è stato salvato: **una copia del file**, così Ristampa funziona anche se l'originale è stato spostato o cancellato, e **le impostazioni usate** (copie, pagine, colore, carta, fronte e retro);
   - **Ristampa così** rifà lo stesso lavoro; **Cambia e stampa** lo apre nell'editor con quelle impostazioni;
   - in fondo, quanto spazio occupano le copie e per quanto tenerle (90 giorni di partenza);
   - con la selezione multipla: Unisci in un PDF, Stampa, Condividi, Elimina.
9. **Stampante** (`09-stampante.png`):
   - lo stato completo in una scheda chiara, con l'etichetta **"In risparmio energetico"** e una riga che spiega che si sveglia da sola alla prossima stampa;
   - la stessa etichetta, più corta, compare nello stato in fondo alla barra, su ogni schermata;
   - gli inchiostri con il numero della cartuccia, la manutenzione della tappa 8 e il collegamento;
   - i "Dettagli tecnici", chiusi, per chi li vuole.
10. **Telefono** (`10-telefono.png`):
    - la Scrivania ha lo stato in alto (con "Risparmio energetico" quando serve), le tre azioni e i recenti con Ristampa;
    - l'editor è a tutto schermo, con Stampa in un foglio che sale dal basso e "Altre opzioni" chiuse in una riga;
    - il ritaglio è a tutto schermo, con i bordi già trovati e Applica in basso, dove arriva il pollice;
    - le schede in basso sono tre (Scrivania, Documenti, Stampante), e i PDF condivisi da altre app si aprono dritti nell'editor.

### I flussi

- PDF: trascina (o ⌘O) → Stampa.
- Copia: Fotocopia → Fai copie.
- Scansione e ritaglio: Scansiona → l'editor si apre col ritaglio pronto → Applica → Salva o Stampa.
- Ristampa: Scrivania (o Documenti) → Ristampa così.

### Perché questa direzione

- **Ogni strumento esiste una volta sola**: il ritaglio, l'anteprima e le opzioni servono per file, scansioni e documenti. Ritaglio, anteprima e stampa da scansione sono tre facce della stessa cosa: un documento che si può guardare, sistemare e mandare dove vuoi.
- **I flussi che si fanno davvero si accorciano.** Fotocopia e ristampa passano da 5–8 passaggi a 2.
- **Resta quello che funziona già.** Lo stato grande sul blu resta a sinistra sulla Scrivania, e altrove si fa piccolo in fondo alla barra senza sparire; gli avvisi con i passi da fare restano uguali.
- **Prepara le tappe 5, 6 e 7.** Ogni modo di arrivare a PrintDesk (trascinare, ⌘O, "Stampa con PrintDesk", Condividi dai telefoni) entra dalla stessa porta.

### Cosa costa

- È il cambiamento più grosso: la navigazione e le schermate di Stampa e Scansione si rifanno.
- I pezzi interni (opzioni, errori, avvisi) si riusano quasi tutti.
- L'editor va disegnato bene perché è la schermata più usata.
- Nell'editor la stampante si vede solo in piccolo, nella colonna a icone. L'avviso grosso però arriva comunque se c'è un problema (`04-stampa-avviso`).

---

## 3. Cosa cambia nelle tappe del piano

- **Tappa 3, stampa completa (in corso).**
  - Le opzioni in lavorazione (intervallo di pagine, senza bordi, fronte-retro guidato, copie come pagine JPEG) vanno bene così e si spostano nel pannello Stampa dell'editor, sotto "Altre opzioni" (`03-altre-opzioni`). **Conviene non investire nell'impaginazione della schermata Stampa di oggi**, che con B sparisce.
  - "Anteprima ed editor" della tappa 3 diventa l'editor B2, con la stampa in corso dentro (B7).
  - Il ritaglio (B3) può stare nella tappa 3 o in una tappa a sé subito dopo.
- **Tappa 4, scansione (fatta).**
  - Funziona tutto. Cambia dove finisce il risultato: nell'editor invece che nella scheda "Ultima scansione".
  - L'Archivio diventa Documenti.
- **Tappa 5, Mac completo.**
  - "Stampa con PrintDesk" dal menu PDF apre il file nell'editor.
  - La modalità scura va pensata anche per l'editor. Il ritaglio ha già lo sfondo scuro, quindi è il punto più facile.
- **Tappe 6 e 7, iPhone e Android.**
  - La struttura è quella di `screenshot/finale/10-telefono.png`.
  - "Condividi dalle altre app" apre l'editor.
- **Tappa 8, pannello stampante.**
  - La pagina Stampante (B8) è la sua casa: manutenzione, dettagli delle cartucce, collegamento.
  - I dettagli tecnici e "Apri pannello web" stanno lì, chiusi.
  - Lo stand-by (B8 lo mostra come esempio) dipende dal lavoro dell'altra sessione e dalla parte "delicata" della tappa 8.
  - L'etichetta "Risparmio energetico" esiste già (canale LEDM): con B si sposta nel blocco di stato della barra.

---

## 4. In che ordine lavorare

Ogni blocco si prova da solo sulla stampante vera. La versione dettagliata, con file, comandi Rust, test e lotti che si possono fare in parallelo, è in `PIANO-LOTTI.md`.

1. **Fondamenta.**
   - Barra laterale: Scrivania, Documenti, Stampante; a icone nell'editor.
   - Blocco di stato in fondo alla barra, grande sulla Scrivania.
   - Pagina Stampante con le parole tecniche tradotte o nascoste.
   - Trascinare un file nella finestra.
   - *S–M.*
2. **Editor di stampa (chiude la tappa 3).**
   - Anteprima vera; pagine da escludere e riordinare; Adatta / Reale / Riempi.
   - Pannello Stampa con le opzioni della tappa 3.
   - Stampa in corso e avvisi dentro l'editor.
   - Inchiostro nel riepilogo.
   - *M.*
3. **Le scansioni entrano nell'editor.**
   - Il risultato si apre nell'editor.
   - Ritaglia, ruota e raddrizza (prima a mano, poi "Rileva bordi").
   - Stampa da scansione e dai Documenti, col comando Rust nuovo per leggere il file.
   - Recenti sulla Scrivania con Ristampa.
   - *M.*
4. **Fotocopia e più pagine dal vetro.** *M.*
5. **Documenti completi.**
   - Miniature, ricerca, filtri, rinomina.
   - Selezione multipla e Unisci.
   - Le stampe in Documenti, con la copia del file e le impostazioni.
   - *M.*
6. **Uscite e tappa 5.**
   - Condividi, trascinare fuori, "Stampa con PrintDesk".
   - Modalità scura.
   - *M.*
7. **Tappa 8: manutenzione nella pagina Stampante.**

I blocchi 1 e 2 sono il minimo perché la nuova struttura stia in piedi. Dal 3 in poi l'ordine si può cambiare.

---

## 5. Le scelte

Sono fatte: le trovi in cima, nella sezione Decisioni. Ognuna è quella che avevo consigliato, tranne la prima, dove alla B si aggiunge la barra laterale della A, e la seconda, dove lo stato piccolo sta in fondo alla barra invece che in alto.

---

## File in questa cartella

- `index.html`: la galleria, con le schermate finali in ordine di percorso.
- `b1-scrivania.html` … `b10-altre-opzioni.html`: i mockup HTML della proposta finale (la galleria li mette in ordine di percorso).
- `PIANO-LOTTI.md`: il piano di lavoro a lotti.
- `screenshot/finale/`: le dieci schermate finali, da `01-scrivania.png` a `10-telefono.png` (a doppia risoluzione).
- `stile.css`, `icone.js`, `img/`: lo stile e le icone comuni dei mockup. Colori, font Fredoka e logo sono quelli del piano.
