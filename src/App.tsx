import { useCallback, useMemo, useState, type ReactNode } from "react";
import { css } from "../styled-system/css";
import type { FoundPrinter, PrinterStatus, PrinterTarget } from "./api";
import {
  clearLastStatus,
  loadPrinter,
  normalizeUuid,
  saveLastStatus,
  savePrinter,
  shortLabel,
  type SavedPrinter,
} from "./lib/storage";
import { NavContext, type Section } from "./lib/nav";
import { usePrinterStatus } from "./lib/usePrinterStatus";
import { useArchive } from "./lib/useArchive";
import { useScanner } from "./lib/useScanner";
import { ArchiveScreen } from "./screens/ArchiveScreen";
import { ScanScreen } from "./screens/ScanScreen";
import { SearchScreen } from "./screens/SearchScreen";
import { StatusScreen } from "./screens/StatusScreen";

export default function App() {
  const [printer, setPrinter] = useState<SavedPrinter | null>(() => loadPrinter());
  const [searching, setSearching] = useState(() => !loadPrinter());

  const choose = useCallback((p: SavedPrinter, status?: PrinterStatus) => {
    clearLastStatus();
    if (status) saveLastStatus(status);
    savePrinter(p);
    setPrinter(p);
    setSearching(false);
  }, []);

  const onFound = (f: FoundPrinter) =>
    choose({
      target: { host: f.address, port: f.port, path: f.path },
      label: shortLabel(f.model ?? f.name),
      uuid: f.uuid,
    });

  const onManual = (target: PrinterTarget, status: PrinterStatus) =>
    choose({ target, label: shortLabel(status.model ?? status.name), uuid: status.uuid }, status);

  const search = (
    <SearchScreen onChoose={onFound} onManual={onManual} onCancel={printer ? () => setSearching(false) : undefined} />
  );

  return (
    <>
      {/* Striscia in alto per trascinare la finestra (la barra del titolo è nascosta) */}
      <div
        data-tauri-drag-region
        className={css({ position: "fixed", top: 0, left: 0, right: 0, h: "38px", zIndex: 10 })}
      />
      {printer ? (
        // Un'altra stampante riparte da zero (stato, scanner, sezione); la
        // stessa con un IP nuovo no
        <Session
          key={normalizeUuid(printer.uuid) ?? printer.target.host}
          printer={printer}
          search={searching ? search : null}
          onMoved={setPrinter}
          onSearch={() => setSearching(true)}
          onManual={onManual}
        />
      ) : (
        search
      )}
    </>
  );
}

// Sezioni con la stampante scelta. Navigazione minima della tappa 4: al
// merge con la tappa 2 (Stampa) si riconcilia qui e in lib/nav.ts.
// Resta montata anche durante la ricerca di un'altra stampante: con
// "Cambia stampante" e poi Annulla la scansione in corso continua, e si
// torna alla sezione di prima.
function Session(props: {
  printer: SavedPrinter;
  /** La schermata di ricerca, al posto delle sezioni finché è aperta */
  search: ReactNode;
  onMoved: (p: SavedPrinter) => void;
  onSearch: () => void;
  onManual: (target: PrinterTarget, status: PrinterStatus) => void;
}) {
  const state = usePrinterStatus(props.printer, props.onMoved);
  // Qui e non nelle schermate: la scansione continua se si cambia sezione
  const archive = useArchive();
  const scanner = useScanner(props.printer, archive.add);
  const [section, setSection] = useState<Section>("status");
  const nav = useMemo(() => ({ section, go: setSection }), [section]);

  if (props.search) return props.search;
  return (
    <NavContext.Provider value={nav}>
      {section === "scan" ? (
        <ScanScreen
          printer={props.printer}
          printerState={state}
          scanner={scanner}
          entries={archive.entries}
          onSearch={props.onSearch}
        />
      ) : section === "archive" ? (
        <ArchiveScreen
          printer={props.printer}
          printerState={state}
          phase={scanner.phase}
          archive={archive}
          onSearch={props.onSearch}
          onScan={() => setSection("scan")}
        />
      ) : (
        <StatusScreen printer={props.printer} state={state} onSearch={props.onSearch} onManual={props.onManual} />
      )}
    </NavContext.Provider>
  );
}
