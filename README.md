# PrintDesk

App per la HP OfficeJet 3833 che funziona senza software né cloud HP: stato, inchiostro,
stampa e scansione via IPP, eSCL e mDNS. Tauri 2, React, TypeScript, Panda CSS e Rust.

Il piano a tappe è in [docs/PIANO.md](docs/PIANO.md); i disegni di riferimento in `design/`.

## Avvio

Servono Node 22, pnpm 10, Rust (rustup) e Xcode.

```bash
pnpm install
pnpm tauri dev
```

## Prove

```bash
pnpm test            # logica dell'interfaccia (vitest)
pnpm test:rust       # IPP, eSCL, PDF, archivio, mDNS, indirizzi (cargo test)
```

Prove dal vivo con la stampante in rete: cercano con mDNS, leggono lo stato via IPP e fanno
una scansione di prova a 75 dpi in grigi dal vetro (il PDF finisce nella cartella temporanea):

```bash
cd src-tauri && cargo test -- --ignored --nocapture
```

## Struttura

- `src-tauri/src/ipp.rs`: codifica e decodifica dei messaggi IPP.
- `src-tauri/src/discovery.rs`: ricerca mDNS dei servizi `_ipp._tcp` e `_uscan._tcp`.
- `src-tauri/src/printer.rs`: `Get-Printer-Attributes` e traduzione dello stato.
- `src-tauri/src/escl.rs`: scanner eSCL (capacità, stato, lavori di scansione).
- `src-tauri/src/pdf.rs`: PDF con le pagine JPEG dello scanner.
- `src-tauri/src/archive.rs`: archivio delle scansioni nella cartella dati dell'app (`scans/`).
- `src/lib/describe.ts`: dallo stato IPP alle parole dell'interfaccia (Pronta., Serve carta., …).
- `src/lib/scan.ts`, `src/lib/useScanner.ts`: impostazioni, avanzamento e archivio della scansione.
- `src/screens/`: schermate Ricerca, Stato, Scansione e Archivio.

## Note sulla stampante

- Il server IPP della OfficeJet non risponde se le intestazioni HTTP sono in minuscolo
  (`content-type`): il client usa `Content-Type`. Ha anche pochi posti per le connessioni,
  per questo l'app fa una richiesta alla volta e non tiene connessioni aperte.
- `media-ready` non è supportato: la carta si deduce da `printer-state-reasons`
  (`media-empty`) e da `media-default`.
- Lo scanner eSCL risponde sulla porta 8080, percorso `eSCL`, e accetta le stesse regole:
  una richiesta alla volta, condivisa con IPP. Non ha 150 dpi (75, 100, 200, 300, 600 e,
  dal vetro, 1200). I dettagli del protocollo osservati sono in testa a `escl.rs`.
