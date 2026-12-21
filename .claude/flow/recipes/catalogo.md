# Ricetta: catalogo

Un documento di lavoro del progetto (catalogo, inventario, tabella di corrispondenze) che altri task useranno come fonte. Non cambia il comportamento dell'app: si misura con test che leggono il documento e lo confrontano con il codice e con i file di design.

## Requisiti nel piano
- Il percorso del documento e il suo formato (titoli, righe con etichette fisse), scritti nelle note del task.
- Un AC per ogni proprietà controllabile del documento (copertura, campi obbligatori, coerenza con il codice o con i file di design), ognuno con un test `unit`.

## Test scritti prima (test-author)
Un agente separato scrive, prima del documento, i test unit (vitest) che lo leggono:
- leggono il documento dal suo percorso e lo analizzano secondo il formato del piano;
- ricavano dal repo l'elenco da coprire (nomi dei test, scenari, file di design) leggendo i file, non con elenchi scritti a mano nel test;
- falliscono oggi perché il documento manca o è incompleto, non per un errore di sintassi.

Poi i test vengono congelati: l'implementer non li può modificare.

## Passi (implementer)
1. Leggi il codice, i test e i file di design che il piano indica, ed eseguili se serve vedere uno stato.
2. Scrivi il documento nel formato del piano, una voce per ogni elemento da coprire, senza segnaposto.
3. Se il piano permette ritocchi ai file di design (per esempio i dati di esempio), cambia solo quello che il piano nomina.
4. Esegui i test degli AC finché sono verdi.

## Verifiche (a script)
Un criterio è pass solo se lo dice `scripts/run-checks.mjs`, come nella ricetta `form`. La suite gira una volta per giro.

## Fatto quando
Tutti gli AC sono pass, i test congelati sono intatti e i gate sono verdi.
