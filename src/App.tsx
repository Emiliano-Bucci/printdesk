import { useCallback, useState } from "react";
import { css } from "../styled-system/css";
import { endpointOf, type Endpoint, type FoundPrinter, type PrinterStatus } from "./api";
import {
  clearLastStatus,
  loadPrinter,
  normalizeUuid,
  printerKey,
  saveLastStatus,
  savePrinter,
  shortLabel,
  type SavedPrinter,
} from "./lib/storage";
import { SearchScreen } from "./screens/SearchScreen";
import { Shell } from "./screens/Shell";

export default function App() {
  const [printer, setPrinter] = useState<SavedPrinter | null>(() => loadPrinter());
  const [searching, setSearching] = useState(() => !loadPrinter());

  const choose = useCallback((chosen: SavedPrinter, status?: PrinterStatus) => {
    // L'UUID si normalizza qui, una volta: mDNS lo dà nudo, IPP con "urn:uuid:"
    const p = { ...chosen, uuid: normalizeUuid(chosen.uuid) };
    clearLastStatus();
    if (status) saveLastStatus(status);
    savePrinter(p);
    setPrinter(p);
    setSearching(false);
  }, []);

  const onFound = (f: FoundPrinter) =>
    choose({
      target: endpointOf(f),
      label: shortLabel(f.model ?? f.name),
      uuid: f.uuid,
    });

  const onManual = (target: Endpoint, status: PrinterStatus) =>
    choose({ target, label: shortLabel(status.model ?? status.name), uuid: status.uuid }, status);

  const search = (
    <SearchScreen onChoose={onFound} onManual={onManual} onCancel={printer ? () => setSearching(false) : undefined} />
  );

  return (
    <>
      {/* Striscia in alto per trascinare la finestra (la barra del titolo è
          nascosta) sopra la ricerca, trasparente: sotto c'è il pannello verde pino
          (tavole cp/ricerca); la finestra della stampante ha la sua barra del
          titolo, nella Shell e nell'editor */}
      {(!printer || searching) && (
        <div
          data-tauri-drag-region
          className={css({ position: "fixed", top: 0, left: 0, right: 0, h: "38px", zIndex: 10 })}
        />
      )}
      {printer ? (
        // Un'altra stampante riparte da zero (stato, stampa, scanner, sezione);
        // la stessa con un indirizzo nuovo no
        <Shell
          key={printerKey(printer)}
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
