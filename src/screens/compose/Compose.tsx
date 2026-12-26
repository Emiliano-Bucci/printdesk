// Il foglio da comporre (tavole design/proposte-ux/componi/vuoto.html e stampa.html), a finestra intera come
// l'editor: a sinistra i fogli, al centro quello che si guarda con i suoi elementi, a destra il pannello.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { css } from "../../../styled-system/css";
import { ArrivedNotice } from "../../components/ArrivedNotice";
import { Question } from "../../components/Question";
import { TrashQuestion } from "../../components/TrashQuestion";
import { DropCover } from "../../components/DropCover";
import { Dialog, Unfold } from "../../components/Reveal";
import { openSheets } from "../../lib/composeSheet";
import { MAX_SHEETS, setPaper, sheetSize, usedSources, type AreaOf } from "../../lib/composition";
import { documentTitle } from "../../lib/documents";
import { FILE_ACCEPT } from "../../lib/imageSize";
import { choicesFor, defaultSettings, findMedia, paperSize, printableArea, type MediaChoice, type PrintSettings } from "../../lib/printOptions";
import { loadPrintSettings, printerKey, type SavedPrinter } from "../../lib/storage";
import { readEntry, type ArchiveState } from "../../lib/useArchive";
import type { BorderlessState } from "../../lib/useBorderless";
import type { CapabilitiesState } from "../../lib/useCapabilities";
import type { CompositionState } from "../../lib/useComposition";
import { useDuplexSetup } from "../../lib/useDuplexSetup";
import { useFileDrop } from "../../lib/useFileDrop";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import type { DocumentPages } from "../../lib/usePrintDraft";
import type { PrintRun } from "../../lib/usePrintRun";
import type { ScannerState } from "../../lib/useScanner";
import { usePrintSettings } from "../../lib/usePrintSettings";
import type { SavedSheets } from "../../lib/useSavedSheets";
import { plural } from "../../lib/words";
import { panel } from "../editor/panels/PrintPanel";
import { underPreviewText } from "../editor/parts";
import { RunCenter, RunSide, runView, useAnswers } from "../editor/RunView";
import { AddScan } from "./AddScan";
import { ComposePanel } from "./ComposePanel";
import { dialogLayer } from "./dialog";
import { PickDocument } from "./PickDocument";
import { PickPages } from "./PickPages";
import { SheetBar } from "./SheetBar";
import { SheetStrip } from "./SheetStrip";
import { Stage } from "./Stage";
import { UnsavedQuestion } from "./UnsavedQuestion";

/** Il margine che una stampante con i bordi non raggiunge, finché la nostra non dice il suo */
const MARGIN_MM = 3;

/** In fondo al dettaglio sotto il nome (tavole componi) */
const SAVED_WORDS: Record<SavedSheets["status"], string | null> = { new: null, pending: "sto salvando", saved: "salvato", failed: "non salvato" };

const paperOf = (m: MediaChoice) => ({ media: m.keyword, width: m.widthHmm / 100, height: m.heightHmm / 100 });

export function Compose({
  work,
  saved,
  leaving,
  unsaved,
  printer,
  run,
  archive,
  scanner,
  caps,
  borderless,
  state,
  blocked,
  bringing,
  onBrought,
  arrived,
  replaces,
  lostCrop,
  onClose,
  onTrash,
  removing,
  under,
}: {
  /** La composizione aperta: la tiene Shell, perché durante la stampa si può uscire e tornare */
  work: CompositionState;
  /** Il suo documento in Documenti */
  saved: SavedSheets;
  /** Si salva e poi si chiude */
  leaving: boolean;
  /** Lasciandolo non si è salvato: cosa fare */
  unsaved: { onStay: () => void; onRetry: () => Promise<void>; onLeave: () => void } | null;
  printer: SavedPrinter;
  run: PrintRun;
  archive: ArchiveState;
  scanner: ScannerState;
  caps: CapabilitiesState;
  borderless: BorderlessState;
  state: PrinterStatusState;
  /** Perché ora non si stampa: un'altra stampa o una scansione in corso */
  blocked?: string;
  /** Le pagine portate dall'editor, da mettere sul foglio appena si apre; prese, si chiama `onBrought` */
  bringing: Promise<DocumentPages> | null;
  onBrought: () => void;
  /** I file arrivati dal Mac mentre si compone: aspettano la chiusura, o si mettono qui */
  arrived: { files: readonly File[]; onTaken: () => void } | null;
  /** Il documento con una stampa da riprendere, che stampando da qui si perde */
  replaces?: string;
  /** Chiudendo si perde un ritaglio del documento da cui si è partiti: `onClose` apre la domanda */
  lostCrop: { open: boolean; text: string; onStay: () => void; onLeave: () => void };
  /** Nel Cestino il foglio aperto, dopo la conferma */
  onTrash: () => void;
  /** Si sta salvando per eliminarlo: il foglio non riceve più niente */
  removing: boolean;
  /** Sotto una finestra di Shell: non prende file */
  under: boolean;
  onClose: () => void;
}) {
  const { ensure } = caps;
  useEffect(() => {
    if (!blocked) ensure();
  }, [ensure, blocked]);
  // Una stampa partita dall'editor o dalla Fotocopia non si vede qui
  const view = runView(run, state, !!run.info?.composed);
  // Un foglio già cominciato (riaperto da Documenti, o lasciato durante la stampa) porta la sua carta, al posto di
  // quella delle impostazioni finché l'utente non le tocca. Uno nuovo prende la loro
  const [ownMedia, setOwnMedia] = useState(() => {
    const started = saved.status !== "new" || !!work.undo || usedSources(work.composition).size > 0;
    return started ? work.composition.paper.media : null;
  });
  const { caps: can } = caps;
  const own = useMemo(
    () => (ownMedia && can ? { ...defaultSettings(choicesFor(can), loadPrintSettings()), media: ownMedia } : null),
    [ownMedia, can],
  );
  const print = usePrintSettings(caps, borderless, !blocked && !view?.running, own, () => setOwnMedia(null));
  const { settings, choices, media } = print;
  const [duplex, confirmDuplex] = useDuplexSetup(printer);
  const [answers, setAnswers] = useAnswers();
  const { composition, edit, adjust } = work;
  const { adapt } = saved;

  // La carta si sceglie nel pannello, con le altre impostazioni, e i fogli la seguono. La prima arriva con le
  // capacità della stampante: non l'ha scelta l'utente, e non si annulla.
  // Così anche quella di un'altra stampante: tornando alla prima, il foglio riprende la sua
  const adoptedFrom = useRef<string | null>(null);
  const printerId = printerKey(printer);
  useLayoutEffect(() => {
    if (!media) return;
    // Quella di un foglio riaperto cambia solo se la stampante non la offre: finché non lo si tocca non si salva
    const follow = adoptedFrom.current === printerId ? edit : ownMedia ? adapt : adjust;
    adoptedFrom.current = printerId;
    follow((c) => setPaper(c, paperOf(media)));
  }, [media, edit, adjust, adapt, ownMedia, printerId]);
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
      if (!settings || !choices || !media || paper.media === settings.media) return;
      // Una carta che questa stampante non ha: il passo si annulla, il foglio resta sulla sua
      if (!findMedia(choices, paper.media)) return adjust((c) => setPaper(c, paperOf(media)));
      print.change({ media: paper.media, ...seen.current.get(paper.media) });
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
      name: saved.name,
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
  const { addPages } = work;
  useEffect(() => {
    if (!bringing) return;
    addPages(bringing, room);
    onBrought();
  }, [bringing]);
  const [picking, setPicking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const sheetsLeft = MAX_SHEETS - count + (work.sheet.elements.length === 0 ? 1 : 0);
  // Chiusa una finestra: annullando il fuoco torna ad Aggiungi, mettendo qualcosa va sul foglio
  const addRef = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const leaveTo = (to: typeof addRef | typeof surface) => to.current?.focus({ preventScroll: true });
  /** Finita la stampa si resta sul foglio, com'era: per uscire c'è Chiudi */
  const backToSheet = () => {
    // Finché c'è il risultato il foglio è inerte, e non prende il fuoco
    flushSync(run.dismiss);
    leaveTo(surface);
  };
  // Chiusa la domanda sul ritaglio, il fuoco torna sul pulsante che l'ha aperta
  const closedBy = useRef<HTMLElement | null>(null);
  const close = (button: HTMLElement) => {
    closedBy.current = button;
    onClose();
  };
  const asksCrop = lostCrop.open;
  useEffect(() => {
    if (!asksCrop) return;
    return () => {
      const at = document.activeElement;
      if (at === document.body || at?.closest('[role="alertdialog"]')) closedBy.current?.focus({ preventScroll: true });
    };
  }, [asksCrop]);
  const from = { onFile: pick, onScan: () => setScanning(true), onDocument: () => setPicking(true) };
  const still = !!view || removing || !!work.cropping;
  const undo = still ? null : travel(work.undo);
  const redo = still ? null : travel(work.redo);
  // Elimina: prima si chiede. La domanda se ne va se il foglio comincia a stamparsi
  const [trashing, setTrashing] = useState(false);
  const trashedBy = useRef<HTMLElement | null>(null);
  const running = !!view?.running;
  useEffect(() => {
    if (running) setTrashing(false);
  }, [running]);
  const asksTrash = trashing && !running;
  // Non ci si è riusciti: il fuoco torna su Elimina
  useEffect(() => {
    if (!removing) return;
    return () => {
      if (trashedBy.current?.isConnected) trashedBy.current.focus({ preventScroll: true });
    };
  }, [removing]);
  // Sotto una finestra il foglio non riceve altro
  const covered = removing || under || asksTrash || picking || scanning || !!work.asking || !!unsaved;
  const free = !view && !work.opening && !covered && !work.cropping;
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
    <main aria-label="Componi un foglio" aria-busy={removing} inert={removing} className={layout}>
      {/* La barra del titolo della finestra, con la pillola (Shell): da qui si trascina */}
      <header data-titlebar data-tauri-drag-region className={titleBar} />
      <SheetBar
        name={(view && run.info?.fileName) ?? saved.name}
        detail={
          view
            ? [run.info?.summary, view.stopped].filter(Boolean).join(" · ")
            : [plural(count, "foglio", "fogli"), media && paperSize(media), removing ? "sposto nel Cestino" : leaving && saved.status === "pending" ? "salvo e chiudo" : SAVED_WORDS[saved.status]].filter(Boolean).join(", ")
        }
        onClose={close}
        from={from}
        opening={work.opening}
        addRef={addRef}
        undo={undo}
        redo={redo}
        cropping={!!work.cropping}
        printing={!!view}
        onTrash={(button) => {
          trashedBy.current = button;
          setTrashing(true);
        }}
        trashOff={running ? "Non durante una stampa" : saved.status === "new" ? "Non c'è ancora niente da eliminare" : undefined}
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
          from={from}
          surface={surface}
          locked={locked}
          undo={undo}
          redo={redo}
          frozen={removing}
          unsaved={saved.error ? { text: saved.error, onRetry: () => void saved.flush() } : null}
          printing={view ? underPreviewText(view.rs, !!view.halt) : undefined}
        />
      )}
      {view ? (
        <aside aria-label="Pannello" className={panel}>
          <RunSide view={view} state={state} documentName={saved.name} answers={answers} onBack={backToSheet} blocked={blocked} />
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
          replaces={replaces}
          top={
            <Unfold open={!!arrived}>
              {arrived && (
                <ArrivedNotice
                  text="È arrivato un documento dal Mac. Si apre quando chiudi il foglio."
                  action="Mettilo su questo foglio"
                  disabled={!free}
                  onAction={() => {
                    // Se non si apre, o si annulla la scelta delle pagine, resta ad aspettare
                    work.addFiles(arrived.files, room, arrived.onTaken);
                    leaveTo(surface);
                  }}
                />
              )}
            </Unfold>
          }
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
        <Dialog open={!!unsaved}>
          {unsaved && (
            <UnsavedQuestion
              reason={saved.error}
              {...unsaved}
              onStay={() => {
                unsaved.onStay();
                leaveTo(surface);
              }}
            />
          )}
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
      <Question
        open={asksCrop}
        title="Chiudere senza salvare?"
        text={lostCrop.text}
        confirm="Chiudi senza salvare"
        onCancel={lostCrop.onStay}
        onConfirm={lostCrop.onLeave}
        from="above"
        className={questionPlace}
      />
      <TrashQuestion
        name={asksTrash ? saved.name : null}
        it="lo"
        onCancel={() => {
          setTrashing(false);
          trashedBy.current?.focus({ preventScroll: true });
        }}
        onConfirm={() => {
          setTrashing(false);
          onTrash();
        }}
        from="above"
        className={trashPlace}
      />
      <DropCover full name={dragging} text="Va sul foglio che stai guardando." />
    </main>
  );
}

// Come nell'editor, sotto Chiudi
const questionPlace = css({ left: "12px", top: "112px", zIndex: 12 });
// Sotto Elimina
const trashPlace = css({ right: "12px", top: "112px", zIndex: 12 });
const titleBar = css({ gridColumn: "1 / -1", h: "titleBar", bg: "titleBar", borderBottom: "1px solid {colors.divider}" });

const layout = css({
  position: "relative",
  display: "grid",
  gridTemplateColumns: "124px minmax(0, 1fr) 320px",
  gridTemplateRows: "auto auto minmax(0, 1fr)",
  h: "100vh",
  minW: 0,
  overflow: "hidden",
});
