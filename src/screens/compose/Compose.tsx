// Il foglio da comporre (tavole design/proposte-ux/componi/vuoto.html e stampa.html), a finestra intera come
// l'editor: a sinistra i fogli, al centro quello che si guarda con i suoi elementi, a destra il pannello.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { css } from "../../../styled-system/css";
import { DropCover } from "../../components/DropCover";
import { Dialog } from "../../components/Reveal";
import { openSheets } from "../../lib/composeSheet";
import { MAX_SHEETS, setPaper, sheetSize, type AreaOf } from "../../lib/composition";
import { documentTitle } from "../../lib/documents";
import { FILE_ACCEPT } from "../../lib/imageSize";
import { paperSize, printableArea, type MediaChoice, type PrintSettings } from "../../lib/printOptions";
import type { SavedPrinter } from "../../lib/storage";
import { readEntry, type ArchiveState } from "../../lib/useArchive";
import type { BorderlessState } from "../../lib/useBorderless";
import type { CapabilitiesState } from "../../lib/useCapabilities";
import type { CompositionState } from "../../lib/useComposition";
import { useDuplexSetup } from "../../lib/useDuplexSetup";
import { useFileDrop } from "../../lib/useFileDrop";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import type { PrintRun } from "../../lib/usePrintRun";
import type { ScannerState } from "../../lib/useScanner";
import { usePrintSettings } from "../../lib/usePrintSettings";
import { plural } from "../../lib/words";
import { DocHead } from "../editor/DocHead";
import { panel } from "../editor/panels/PrintPanel";
import { underPreviewText } from "../editor/parts";
import { RunCenter, RunSide, runView, useAnswers } from "../editor/RunView";
import { AddScan } from "./AddScan";
import { ComposePanel } from "./ComposePanel";
import { dialogLayer } from "./dialog";
import { PickDocument } from "./PickDocument";
import { PickPages } from "./PickPages";
import { SheetStrip } from "./SheetStrip";
import { Stage } from "./Stage";

/** Il margine che una stampante con i bordi non raggiunge, finché la nostra non dice il suo */
const MARGIN_MM = 3;

const UNTITLED = "Foglio senza titolo";

const paperOf = (m: MediaChoice) => ({ media: m.keyword, width: m.widthHmm / 100, height: m.heightHmm / 100 });

export function Compose({
  work,
  printer,
  run,
  archive,
  scanner,
  caps,
  borderless,
  state,
  blocked,
  onClose,
}: {
  /** La composizione aperta: la tiene Shell, perché durante la stampa si può uscire e tornare */
  work: CompositionState;
  printer: SavedPrinter;
  run: PrintRun;
  archive: ArchiveState;
  scanner: ScannerState;
  caps: CapabilitiesState;
  borderless: BorderlessState;
  state: PrinterStatusState;
  /** Perché ora non si stampa: un'altra stampa o una scansione in corso */
  blocked?: string;
  onClose: () => void;
}) {
  const { ensure } = caps;
  useEffect(() => {
    if (!blocked) ensure();
  }, [ensure, blocked]);
  // Una stampa partita dall'editor o dalla Fotocopia non si vede qui
  const view = runView(run, state, !!run.info?.composed);
  const print = usePrintSettings(caps, borderless, !blocked && !view?.running);
  const { settings, choices, media } = print;
  const [duplex, confirmDuplex] = useDuplexSetup(printer);
  const [answers, setAnswers] = useAnswers();
  const { composition, edit, adjust } = work;

  // La carta si sceglie nel pannello, con le altre impostazioni, e i fogli la seguono. La prima arriva con le
  // capacità della stampante: non l'ha scelta l'utente, e non si annulla
  const adopted = useRef(false);
  useLayoutEffect(() => {
    if (!media) return;
    const follow = adopted.current ? edit : adjust;
    adopted.current = true;
    follow((c) => setPaper(c, paperOf(media)));
  }, [media, edit, adjust]);
  // Annullando un cambio di carta torna indietro anche l'impostazione, con il tipo e i margini che aveva quella
  // carta: «Senza bordi» li cambia insieme
  const seen = useRef(new Map<string, Pick<PrintSettings, "mediaType" | "borderless">>());
  useEffect(() => {
    if (settings) seen.current.set(settings.media, { mediaType: settings.mediaType, borderless: settings.borderless });
  }, [settings]);
  const travel = (step: typeof work.undo) =>
    step &&
    (() => {
      const { paper } = step();
      if (settings && paper.media !== settings.media) print.change({ media: paper.media, ...seen.current.get(paper.media) });
    });

  const size = sheetSize(composition);
  const count = composition.sheets.length;
  const reach = (upsideDown: boolean) => (settings && choices ? printableArea(settings, choices, composition.landscape, upsideDown) : null);
  const [area, areaUpsideDown] = [reach(false), reach(true)];
  // Con il fronte e retro i fogli pari sono i retro, che possono uscire capovolti
  const backsUpsideDown = !!settings?.duplex && duplex.upsideDown;
  const areaOf: AreaOf | null = area && areaUpsideDown && ((i) => (backsUpsideDown && i % 2 === 1 ? areaUpsideDown : area));
  const here = areaOf?.(work.index) ?? null;

  const { select } = work;
  const { sheets } = composition;
  // Durante la stampa si guarda il foglio in lavorazione
  const printingSheet = view?.running && !view.tried ? (view.rs.current?.page ?? null) : null;
  const sheetsRef = useRef(sheets);
  sheetsRef.current = sheets;
  const selectRef = useRef(select);
  selectRef.current = select;
  useEffect(() => {
    const sheet = printingSheet === null ? undefined : sheetsRef.current[printingSheet - 1];
    if (sheet) selectRef.current(sheet.id);
  }, [printingSheet]);

  const startPrint = () => {
    if (!settings || !choices || !area || !areaUpsideDown) return;
    work.choose(null);
    const files = new Map([...work.sources].map(([id, s]) => [id, s.file]));
    run.startSheets({
      name: UNTITLED,
      sheets: count,
      open: () => openSheets(composition, files, (upsideDown) => (upsideDown ? areaUpsideDown : area)),
      settings,
      choices,
      duplex,
    });
  };
  const startTest = () => {
    if (!settings || !choices) return;
    work.choose(null);
    run.startTestSheet({ choices, color: settings.color, duplex, composed: true });
  };

  const input = useRef<HTMLInputElement>(null);
  const pick = useCallback(() => input.current?.click(), []);
  // Le proporzioni valgono per tutti gli elementi, dal pannello e trascinando un angolo
  const [locked, setLocked] = useState(true);

  const guess = { x: MARGIN_MM, y: MARGIN_MM, width: size.width - 2 * MARGIN_MM, height: size.height - 2 * MARGIN_MM };
  const room: AreaOf = areaOf ?? (() => guess);
  const add = (files: readonly File[]) => work.addFiles(files, room);
  const [picking, setPicking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const sheetsLeft = MAX_SHEETS - count + (work.sheet.elements.length === 0 ? 1 : 0);
  // Chiusa una finestra: annullando il fuoco torna ad Aggiungi, mettendo qualcosa va sul foglio
  const addRef = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const leaveTo = (to: typeof addRef | typeof surface) => to.current?.focus({ preventScroll: true });
  // Sotto una finestra il foglio non riceve altro
  const covered = picking || scanning || !!work.asking;
  const free = !view && !work.opening && !covered;
  const dragging = useFileDrop(free, add);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.key.toLowerCase() !== "o") return;
      e.preventDefault();
      if (free) pick();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick, free]);

  return (
    <main aria-label="Componi un foglio" className={layout}>
      <DocHead
        name={(view && run.info?.fileName) ?? UNTITLED}
        detail={
          view
            ? [run.info?.summary, view.stopped].filter(Boolean).join(" · ")
            : [plural(count, "foglio", "fogli"), media && paperSize(media)].filter(Boolean).join(", ")
        }
        printing={!!view?.running}
        onClose={onClose}
      />
      {!view?.testDone && (
        <SheetStrip work={work} marks={view?.marks ?? null} ended={view?.rs.phase === "failed" || view?.rs.phase === "canceled"} />
      )}
      {view?.takesCenter ? (
        <RunCenter view={view} duplex={duplex} onDuplex={confirmDuplex} onAnswers={setAnswers} blocked={blocked} />
      ) : (
        <Stage
          work={work}
          areaOf={areaOf}
          from={{ onFile: pick, onScan: () => setScanning(true), onDocument: () => setPicking(true) }}
          addRef={addRef}
          surface={surface}
          locked={locked}
          undo={view ? null : travel(work.undo)}
          redo={view ? null : travel(work.redo)}
          printing={view ? underPreviewText(view.rs, !!view.halt) : undefined}
        />
      )}
      {view ? (
        <aside aria-label="Pannello" className={panel}>
          <RunSide view={view} state={state} documentName={UNTITLED} answers={answers} onDone={onClose} blocked={blocked} />
        </aside>
      ) : (
        <ComposePanel
          work={work}
          caps={caps}
          borderlessLoading={borderless.loading}
          print={print}
          state={state}
          duplex={duplex}
          blocked={blocked}
          area={here}
          locked={locked}
          onLock={setLocked}
          onPrint={startPrint}
          onTestSheet={startTest}
        />
      )}
      <input
        ref={input}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        hidden
        disabled={work.opening || !!view}
        aria-label="Aggiungi un file al foglio"
        onChange={(e) => {
          add(Array.from(e.target.files ?? []));
          e.target.value = ""; // lo stesso file si può riscegliere
        }}
      />
      <div className={dialogLayer}>
        <Dialog open={picking}>
          <PickDocument
            archive={archive}
            onCancel={() => {
              setPicking(false);
              leaveTo(addRef);
            }}
            onPlace={(entry) => {
              setPicking(false);
              leaveTo(surface);
              const read = async () => {
                const doc = await readEntry(entry.id);
                return typeof doc === "string" ? doc : doc.files;
              };
              work.addDocument(documentTitle(entry), read, room);
            }}
          />
        </Dialog>
        <Dialog open={scanning}>
          <AddScan
            scanner={scanner}
            blocked={blocked}
            sheet={work.index + 1}
            sheetsLeft={sheetsLeft}
            room={room(work.index)}
            refuses={work.refuses}
            savePages={archive.savePages}
            onCancel={() => {
              setScanning(false);
              leaveTo(addRef);
            }}
            onPlace={(files, how) => {
              setScanning(false);
              leaveTo(surface);
              work.addScan(files, how, room);
            }}
          />
        </Dialog>
        <Dialog open={!!work.asking}>
          {work.asking && (
            <PickPages
              {...work.asking}
              sheetsLeft={sheetsLeft}
              onCancel={() => {
                work.cancelAsked();
                leaveTo(addRef);
              }}
              onPlace={(chosen, how) => {
                work.placeAsked(chosen, how, room);
                leaveTo(surface);
              }}
            />
          )}
        </Dialog>
      </div>
      <DropCover full name={dragging} text="Va sul foglio che stai guardando." />
    </main>
  );
}

const layout = css({
  display: "grid",
  gridTemplateColumns: "124px minmax(0, 1fr) 320px",
  gridTemplateRows: "auto minmax(0, 1fr)",
  h: "100vh",
  minW: 0,
  overflow: "hidden",
});
