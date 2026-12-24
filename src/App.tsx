import { useCallback, useState } from "react";
import { css } from "../styled-system/css";
import { endpointOf, type Endpoint, type FoundPrinter, type PrinterStatus } from "./api";
import { Version } from "./components/Version";
import { shortLabel, type SavedPrinter } from "./lib/storage";
import { usePrinters } from "./lib/usePrinters";
import { SearchScreen } from "./screens/SearchScreen";
import { Shell } from "./screens/Shell";

export default function App() {
  const printers = usePrinters();
  const { active: printer, use } = printers;
  const [searching, setSearching] = useState(() => !printer);

  const choose = useCallback(
    (chosen: SavedPrinter, status?: PrinterStatus) => {
      use(chosen, status);
      setSearching(false);
    },
    [use],
  );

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
        // Resta montata anche con un'altra stampante: il documento o il foglio
        // aperto non si perde, e ripartono solo gli hook della stampante
        <Shell
          printer={printer}
          search={searching ? search : null}
          onMoved={use}
          onSearch={() => setSearching(true)}
          onManual={onManual}
        />
      ) : (
        search
      )}
      <Version />
    </>
  );
}
