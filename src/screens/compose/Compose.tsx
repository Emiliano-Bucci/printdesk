// Il foglio da comporre (tavole design/proposte-ux/componi/vuoto.html e stampa.html), a finestra intera come
// l'editor: a sinistra i fogli, al centro quello che si guarda con i suoi elementi, a destra il pannello.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { css } from "../../../styled-system/css";
import { DropCover } from "../../components/DropCover";
import { setPaper, sheetSize } from "../../lib/composition";
import { FILE_ACCEPT } from "../../lib/imageSize";
import { paperSize, printableArea, type MediaChoice, type PrintSettings } from "../../lib/printOptions";
import type { BorderlessState } from "../../lib/useBorderless";
import type { CapabilitiesState } from "../../lib/useCapabilities";
import { useComposition } from "../../lib/useComposition";
import { useFileDrop } from "../../lib/useFileDrop";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import { usePrintSettings } from "../../lib/usePrintSettings";
import { plural } from "../../lib/words";
import { DocHead } from "../editor/DocHead";
import { ComposePanel } from "./ComposePanel";
import { SheetStrip } from "./SheetStrip";
import { Stage } from "./Stage";

/** Il margine che una stampante con i bordi non raggiunge, finché la nostra non dice il suo */
const MARGIN_MM = 3;

const UNTITLED = "Foglio senza titolo";

const paperOf = (m: MediaChoice) => ({ media: m.keyword, width: m.widthHmm / 100, height: m.heightHmm / 100 });

export function Compose({
  caps,
  borderless,
  state,
  blocked,
  onClose,
}: {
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

  const add = (files: readonly File[]) =>
    work.addFiles(
      files,
      area ?? { x: MARGIN_MM, y: MARGIN_MM, width: size.width - 2 * MARGIN_MM, height: size.height - 2 * MARGIN_MM },
    );
  const dragging = useFileDrop(!work.opening, add);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.key.toLowerCase() !== "o") return;
      e.preventDefault();
      pick();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick]);

  return (
    <main aria-label="Componi un foglio" className={layout}>
      <DocHead
        name={UNTITLED}
        detail={[plural(composition.sheets.length, "foglio", "fogli"), media && paperSize(media)].filter(Boolean).join(", ")}
        printing={false}
        onClose={onClose}
      />
      <SheetStrip work={work} />
      <Stage work={work} area={area} onPick={pick} locked={locked} undo={travel(work.undo)} redo={travel(work.redo)} />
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
