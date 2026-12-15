import { useCallback, useState } from "react";
import { css } from "../styled-system/css";
import type { FoundPrinter, PrinterStatus, PrinterTarget } from "./api";
import { clearLastStatus, loadPrinter, saveLastStatus, savePrinter, shortLabel, type SavedPrinter } from "./lib/storage";
import { usePrinterStatus } from "./lib/usePrinterStatus";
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

  return (
    <>
      {/* Striscia in alto per trascinare la finestra (la barra del titolo è nascosta) */}
      <div
        data-tauri-drag-region
        className={css({ position: "fixed", top: 0, left: 0, right: 0, h: "38px", zIndex: 10 })}
      />
      {searching || !printer ? (
        <SearchScreen
          onChoose={onFound}
          onManual={onManual}
          onCancel={printer ? () => setSearching(false) : undefined}
        />
      ) : (
        <Status printer={printer} onMoved={setPrinter} onSearch={() => setSearching(true)} onManual={onManual} />
      )}
    </>
  );
}

function Status(props: {
  printer: SavedPrinter;
  onMoved: (p: SavedPrinter) => void;
  onSearch: () => void;
  onManual: (target: PrinterTarget, status: PrinterStatus) => void;
}) {
  const state = usePrinterStatus(props.printer, props.onMoved);
  return <StatusScreen printer={props.printer} state={state} onSearch={props.onSearch} onManual={props.onManual} />;
}
