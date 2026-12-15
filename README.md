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
pnpm test:rust       # codifica IPP, mDNS, indirizzi (cargo test)
```

Prova dal vivo con la stampante in rete (cerca con mDNS e legge lo stato via IPP):

```bash
cd src-tauri && cargo test -- --ignored --nocapture
```

## Struttura

- `src-tauri/src/ipp.rs`: codifica e decodifica dei messaggi IPP.
- `src-tauri/src/discovery.rs`: ricerca mDNS del servizio `_ipp._tcp`.
- `src-tauri/src/printer.rs`: `Get-Printer-Attributes` e traduzione dello stato.
- `src/lib/describe.ts`: dallo stato IPP alle parole dell'interfaccia (Pronta., Serve carta., …).
- `src/screens/`: schermate Ricerca e Stato.

## Note sulla stampante

- Il server IPP della OfficeJet non risponde se le intestazioni HTTP sono in minuscolo
  (`content-type`): il client usa `Content-Type`. Ha anche pochi posti per le connessioni,
  per questo l'app fa una richiesta alla volta e non tiene connessioni aperte.
- `media-ready` non è supportato: la carta si deduce da `printer-state-reasons`
  (`media-empty`) e da `media-default`.
