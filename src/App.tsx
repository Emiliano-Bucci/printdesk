import { css } from "../styled-system/css";
import type { Endpoint, PrinterStatus } from "./api";
import { Version } from "./components/Version";
import { shortLabel } from "./lib/storage";
import { savedFrom } from "./lib/useNearby";
import { usePrinters } from "./lib/usePrinters";
import { SearchScreen } from "./screens/SearchScreen";
import { Shell } from "./screens/Shell";

export default function App() {
  const printers = usePrinters();
  const { active: printer, use } = printers;
  const onManual = (target: Endpoint, status: PrinterStatus) =>
    use({ target, label: shortLabel(status.model ?? status.name), uuid: status.uuid }, status);

  return (
    <>
      {/* Striscia in alto per trascinare la finestra (la barra del titolo è
          nascosta) sopra la ricerca, trasparente: sotto c'è il pannello verde pino
          (tavole cp/ricerca); la finestra della stampante ha la sua barra del
          titolo, nella Shell e nell'editor */}
      {!printer && (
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
          printers={printers}
          onMoved={use}
          onManual={onManual}
        />
      ) : (
        <SearchScreen onChoose={(f) => use(savedFrom(f))} onManual={onManual} />
      )}
      <Version />
    </>
  );
}
