// La finestra della stampante scelta: la barra laterale (Scrivania,
// Documenti, Stampante e lo stato) e la pagina a destra. Stampa e Scansione si
// aprono dai riquadri della Scrivania. Stato, stampa e scansione restano vivi
// cambiando pagina.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { css } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";
import type { Endpoint, PrinterStatus } from "../api";
import { Sidebar, type Place } from "../components/Sidebar";
import { StatusBlock } from "../components/StatusBlock";
import { IMAGE_ACCEPT } from "../lib/imageSize";
import { isRunning } from "../lib/printRun";
import type { SavedPrinter } from "../lib/storage";
import { useArchive } from "../lib/useArchive";
import { useBorderless } from "../lib/useBorderless";
import { useCapabilities } from "../lib/useCapabilities";
import { usePrintDraft } from "../lib/usePrintDraft";
import { usePrinterDetails } from "../lib/usePrinterDetails";
import { usePrinterStatus } from "../lib/usePrinterStatus";
import { usePrintRun } from "../lib/usePrintRun";
import { useScanner } from "../lib/useScanner";
import { DeskScreen } from "./DeskScreen";
import { DocumentsScreen } from "./DocumentsScreen";
import { PrinterScreen } from "./PrinterScreen";
import { PrintScreen } from "./PrintScreen";
import { ScanScreen } from "./ScanScreen";
import { statusView } from "../lib/statusView";

type Page = Place | "stampa" | "scansione";

/**
 * La barra a icone si prova per ora solo da e2e (?barra-stretta): nell'app
 * arriva con il documento aperto, in un lotto successivo.
 */
const NARROW = import.meta.env.DEV && import.meta.env.MODE === "e2e" && new URLSearchParams(window.location.search).has("barra-stretta");

/**
 * Resta montata anche mentre si cerca un'altra stampante (`search`): con
 * Annulla si torna alla pagina di prima, con il file scelto.
 */
export function Shell(props: {
  printer: SavedPrinter;
  /** La schermata di ricerca, al posto della finestra finché è aperta */
  search: ReactNode;
  onMoved: (p: SavedPrinter) => void;
  onSearch: () => void;
  onManual: (target: Endpoint, status: PrinterStatus) => void;
}) {
  const run = usePrintRun(props.printer);
  const printing = isRunning(run.state);
  const archive = useArchive();
  const scanner = useScanner(props.printer, archive.add);
  const scanning = scanner.phase !== null;
  // Durante una stampa o una scansione la stampante non si cambia, né a mano
  // né con il nuovo indirizzo ritrovato in rete: il lavoro si ferma, non si sposta
  const locked = printing ? "Non durante una stampa" : scanning ? "Non durante una scansione" : undefined;
  const state = usePrinterStatus(props.printer, props.onMoved, !!locked);
  const caps = useCapabilities(props.printer);
  const borderless = useBorderless(props.printer.target);
  const [page, setPage] = useState<Page>("scrivania");
  // Qui e non nella pagina: un comando partito resta in vista tornandoci
  const details = usePrinterDetails(props.printer, page === "stampante");
  // Un pulsante dentro la pagina (un riquadro, "Cosa fare", "Dettagli") la
  // cambia: il focus va sul titolo della nuova, non sul body. Con la barra
  // laterale resta sulla voce. Solo se la pagina cambia davvero: sulla stessa
  // l'effetto non scatta, e il segnale resterebbe acceso per il clic dopo
  const focusTitle = useRef(false);
  const pageRef = useRef(page);
  pageRef.current = page;
  const goInside = useCallback((p: Page) => {
    if (p !== pageRef.current) focusTitle.current = true;
    setPage(p);
  }, []);
  useEffect(() => {
    if (!focusTitle.current) return;
    focusTitle.current = false;
    const heading = document.querySelector<HTMLElement>("main h2") ?? document.querySelector<HTMLElement>("main");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [page]);
  const canChoose = !printing && !props.search;
  const draft = usePrintDraft({ enabled: canChoose, onDropped: () => goInside("stampa") });
  const onSearch = locked ? undefined : props.onSearch;
  // Un solo campo per scegliere il file: il riquadro "Stampa un file", ⌘O e
  // "Scegli il file" nella pagina Stampa lo aprono tutti
  const input = useRef<HTMLInputElement>(null);
  const canChooseRef = useRef(canChoose);
  canChooseRef.current = canChoose;
  const pick = useCallback(() => {
    if (canChooseRef.current) input.current?.click();
  }, []);
  // Stampa un file: prima la scelta del file, e la pagina Stampa solo quando
  // c'è (onChange del campo); annullata la scelta, si resta dov'eri. Durante
  // una stampa porta all'avanzamento
  const openPrint = useCallback(() => {
    if (canChooseRef.current) pick();
    else goInside("stampa");
  }, [pick, goInside]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "o") return;
      // Il menu dell'app non c'è: senza preventDefault il webview non fa niente, ma meglio esplicito
      e.preventDefault();
      if (e.repeat) return;
      pick();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick]);

  const view = statusView(state, { state: run.state, fileName: run.info?.fileName ?? "" }, scanner.phase);
  const toScan = () => goInside("scansione");
  // Stampa e Scansione sono sottopagine della Scrivania: la voce resta accesa (aria-current="true")
  const sub = page === "stampa" || page === "scansione";
  const place: Place = sub ? "scrivania" : page;
  // Il lotto 2 aggiunge qui l'editor: || page === "editor"
  const narrow = NARROW;

  if (props.search) return props.search;

  let content: ReactNode;
  switch (page) {
    case "stampa":
      content = (
        <PrintScreen
          printer={props.printer}
          state={state}
          caps={caps}
          borderless={borderless}
          run={run}
          draft={draft}
          onPick={pick}
          // Stampa e scansione non vanno insieme: la stampante ne fa una alla volta
          blocked={scanning ? "Non durante una scansione" : undefined}
        />
      );
      break;
    case "scansione":
      content = (
        <ScanScreen
          printerState={state}
          scanner={scanner}
          entries={archive.entries}
          blocked={printing ? "Non durante una stampa" : undefined}
        />
      );
      break;
    case "documenti":
      content = <DocumentsScreen archive={archive} onScan={toScan} />;
      break;
    case "stampante":
      content = (
        <PrinterScreen
          printer={props.printer}
          state={state}
          view={view}
          onScan={toScan}
          onSearch={onSearch}
          onManual={props.onManual}
          locked={locked}
          details={details}
        />
      );
      break;
    default:
      content = (
        <DeskScreen
          state={state}
          view={view}
          archive={archive}
          dragging={draft.dragging}
          onPrint={openPrint}
          onScan={toScan}
          onDocuments={() => goInside("documenti")}
          // Con una stampa in corso il suo avviso è nella pagina Stampa
          onTrouble={() => goInside(printing ? "stampa" : "stampante")}
        />
      );
  }

  return (
    <div
      className={css({ display: "grid", h: "100vh", overflow: "hidden" })}
      style={{ gridTemplateColumns: `${token.var(narrow ? "sizes.rail" : "sizes.sidebar")} minmax(0, 1fr)` }}
    >
      <input
        ref={input}
        type="file"
        accept={`application/pdf,.pdf,${IMAGE_ACCEPT}`}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          // Una stampa partita mentre la finestra era aperta: il file non si cambia
          if (f && canChooseRef.current) {
            draft.choose(f);
            goInside("stampa");
          }
          e.target.value = ""; // lo stesso file si può riscegliere
        }}
      />
      <Sidebar current={place} sub={sub} go={setPage} documents={archive.entries?.length ?? 0} narrow={narrow}>
        <StatusBlock
          size={narrow ? "rail" : page === "scrivania" ? "big" : "small"}
          caption={props.printer.label}
          view={view}
          // Sulla pagina Stampante "Cambia stampante" c'è già, nella scheda
          onChangePrinter={page === "stampante" ? undefined : onSearch}
          locked={page === "stampante" ? undefined : locked}
          onDetails={page === "scrivania" ? () => goInside("stampante") : undefined}
        />
      </Sidebar>
      {content}
    </div>
  );
}
