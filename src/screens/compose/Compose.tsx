// Il foglio da comporre (tavole design/proposte-ux/componi/vuoto.html e stampa.html), a finestra intera come
// l'editor: a sinistra i fogli, al centro quello che si guarda con i suoi elementi, a destra il pannello.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { css } from "../../../styled-system/css";
import { DropCover } from "../../components/DropCover";
import { Dialog } from "../../components/Reveal";
import { MAX_SHEETS, setPaper, sheetSize } from "../../lib/composition";
import { documentTitle } from "../../lib/documents";
import { FILE_ACCEPT } from "../../lib/imageSize";
import { paperSize, printableArea, type MediaChoice, type PrintSettings } from "../../lib/printOptions";
import { readEntry, type ArchiveState } from "../../lib/useArchive";
import type { BorderlessState } from "../../lib/useBorderless";
import type { CapabilitiesState } from "../../lib/useCapabilities";
import { useComposition } from "../../lib/useComposition";
import { useFileDrop } from "../../lib/useFileDrop";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import type { ScannerState } from "../../lib/useScanner";
import { usePrintSettings } from "../../lib/usePrintSettings";
import { plural } from "../../lib/words";
import { DocHead } from "../editor/DocHead";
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
  archive,
  scanner,
  caps,
  borderless,
  state,
  blocked,
  onClose,
}: {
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
  const print = usePrintSettings(caps, borderless, !blocked);
  const { settings, choices, media } = print;
  const work = useComposition();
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
  const area = settings && choices ? printableArea(settings, choices, composition.landscape) : null;

  const input = useRef<HTMLInputElement>(null);
  const pick = useCallback(() => input.current?.click(), []);
  // Le proporzioni valgono per tutti gli elementi, dal pannello e trascinando un angolo
  const [locked, setLocked] = useState(true);

  const room = area ?? { x: MARGIN_MM, y: MARGIN_MM, width: size.width - 2 * MARGIN_MM, height: size.height - 2 * MARGIN_MM };
  const add = (files: readonly File[]) => work.addFiles(files, room);
  const [picking, setPicking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const sheetsLeft = MAX_SHEETS - composition.sheets.length + (work.sheet.elements.length === 0 ? 1 : 0);
  // Chiusa una finestra: annullando il fuoco torna ad Aggiungi, mettendo qualcosa va sul foglio
  const addRef = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const leaveTo = (to: typeof addRef | typeof surface) => to.current?.focus({ preventScroll: true });
  // Sotto una finestra il foglio non riceve altro
  const covered = picking || scanning || !!work.asking;
  const free = !work.opening && !covered;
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
        name={UNTITLED}
        detail={[plural(composition.sheets.length, "foglio", "fogli"), media && paperSize(media)].filter(Boolean).join(", ")}
        printing={false}
        onClose={onClose}
      />
      <SheetStrip work={work} />
      <Stage
        work={work}
        area={area}
        from={{ onFile: pick, onScan: () => setScanning(true), onDocument: () => setPicking(true) }}
        addRef={addRef}
        surface={surface}
        locked={locked}
        undo={travel(work.undo)}
        redo={travel(work.redo)}
      />
      <ComposePanel
        work={work}
        caps={caps}
        borderlessLoading={borderless.loading}
        print={print}
        state={state}
        blocked={blocked}
        area={area}
        locked={locked}
        onLock={setLocked}
      />
      <input
        ref={input}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        hidden
        disabled={work.opening}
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
            room={room}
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
