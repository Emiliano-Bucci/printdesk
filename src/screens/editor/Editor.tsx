// L'editor (design/proposte-ux/b2-editor-stampa.html): ogni file si apre qui.
// In alto il documento, a sinistra le pagine, al centro l'anteprima, a destra
// il pannello. La stampa in corso e i suoi avvisi restano nell'editor: il
// pannello mostra come va, la colonna quali pagine sono uscite. In modalità
// scansione (lotto 4) il pannello è "Scansiona più pagine": le pagine arrivano
// dallo scanner, una dopo l'altra, in fondo alla colonna. Con "Fatto" vanno in
// un PDF in Documenti, e l'editor torna al pannello Stampa con quel documento.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MAX_SAVED_PAGES, type ArchiveEntry } from "../../api";
import { css } from "../../../styled-system/css";
import { MovedCard } from "../../components/MovedCard";
import { haltFor } from "../../lib/halt";
import { chosenPages } from "../../lib/pageRange";
import { CROP_DPI, effectiveFit, type PageDocument } from "../../lib/pages";
import { isRunning, pageMarks } from "../../lib/printRun";
import { pausedAt, sheetText } from "../../lib/runText";
import { mediaShort } from "../../lib/printOptions";
import type { SavedPrinter } from "../../lib/storage";
import type { BorderlessState } from "../../lib/useBorderless";
import { croppedName, saveFailure } from "../../lib/useArchive";
import type { CapabilitiesState } from "../../lib/useCapabilities";
import { useDuplexSetup } from "../../lib/useDuplexSetup";
import type { EditorDraft } from "../../lib/usePrintDraft";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import type { ScannerState } from "../../lib/useScanner";
import { documentName, type PrintRun } from "../../lib/usePrintRun";
import { usePrintSettings } from "../../lib/usePrintSettings";
import { plural } from "../../lib/words";
import { CropStage } from "./CropStage";
import { DocHead, firstIsPdf, type DocSave } from "./DocHead";
import { DuplexCheck } from "./DuplexCheck";
import { PageStrip } from "./PageStrip";
import { PrintPanel } from "./panels/PrintPanel";
import { SCAN_TITLE, ScanPanel, ScanStage, useScanSession, type SavePages } from "./panels/ScanPanel";
import { Preview } from "./Preview";
import { RunPaused } from "./RunPaused";
import { RunProgress } from "./RunProgress";
import { RunResult } from "./RunResult";
import { TurnSheets } from "./TurnSheets";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  caps: CapabilitiesState;
  borderless: BorderlessState;
  run: PrintRun;
  draft: EditorDraft;
  /** Apre la scelta dei file da aggiungere in fondo */
  onAdd: () => void;
  /** Torna alla Scrivania: la stampa in corso continua */
  onClose: () => void;
  /** Perché ora non si stampa: una scansione in corso (stampa e scansione
   *  usano la stessa coda della stampante, e la scansione la tiene a lungo) */
  blocked?: string;
  /** Ristampa così: la stampa riaperta parte da sola appena si può */
  autoPrint?: boolean;
  /** Ristampa così ha deciso, partita o no */
  onAutoPrint?: () => void;
  /** Salva pagine JPEG come documento nuovo in Documenti: la voce salvata o il testo dell'errore */
  onSavePages: SavePages;
  /** Una scansione dal vetro appena salvata: aperto il documento, il ritaglio parte sulla prima pagina */
  cropFirst?: boolean;
  /** Il ritaglio della scansione è aperto (o non serve più) */
  onCropFirst?: () => void;
  /**
   * La modalità scansione: il pannello "Scansiona più pagine" al posto del
   * pannello Stampa, con il perché ora non si scansiona (una stampa in corso).
   * `onSaved`: le pagine sono in Documenti, la modalità scansione finisce
   */
  scan?: { scanner: ScannerState; blocked?: string; onSaved: (entry: ArchiveEntry) => void };
}

/** Il file riaperto o le sue impostazioni non sono più quelli della stampa */
const STALE_REPRINT = "Alcune impostazioni non sono più disponibili: controlla prima di stampare";

export function Editor({
  printer,
  state,
  caps,
  borderless,
  run,
  draft,
  onAdd,
  onClose,
  blocked,
  autoPrint,
  onAutoPrint,
  onSavePages,
  cropFirst,
  onCropFirst,
  scan,
}: Props) {
  const { ensure } = caps;
  // Durante una scansione la coda della stampante è occupata: le capacità si chiedono dopo
  useEffect(() => {
    if (!blocked) ensure();
  }, [ensure, blocked]);
  const { status, error } = state;
  const onScanSaved = scan?.onSaved;
  const session = useScanSession(scan?.scanner ?? null, draft, onSavePages, (entry) => onScanSaved?.(entry));
  // Salvate le pagine, il pannello Scansiona (e il suo "Fatto") se ne va: il
  // focus va sul nome del documento salvato, non si perde sul body
  const root = useRef<HTMLElement>(null);
  const inScan = !!session;
  const wasScan = useRef(inScan);
  useEffect(() => {
    const was = wasScan.current;
    wasScan.current = inScan;
    if (!was || inScan) return;
    // Il primo h2 dell'editor è il nome del documento (DocHead)
    const title = root.current?.querySelector<HTMLElement>("h2");
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }, [inScan]);
  // In modalità scansione la stampa (di un altro documento) non si vede qui
  const rs = session ? null : run.state;
  const running = isRunning(rs);
  const reopened = draft.reopened;
  const print = usePrintSettings(caps, borderless, !running && !blocked, reopened?.settings ?? null, draft.dropReopened);
  // La stampa riaperta non torna tutta: impostazioni non più offerte, o pagine diverse
  const stale = !!reopened && !draft.error && (print.stale || reopened.same === false);
  const [duplex, confirmDuplex] = useDuplexSetup(printer);
  const info = run.info;
  const fileName = info?.fileName ?? "";
  const summaryText = info?.summary ?? "";
  // Solo un avviso che ferma la stampa sospende la vista "In stampa".
  // Mentre si girano i fogli il vassoio è vuoto apposta: niente avvisi della carta
  const halt = running && rs && rs.phase !== "turn" ? haltFor(rs, status, error) : undefined;
  const tried = info?.testSheet;
  const testDone = !!rs && !!tried && rs.phase === "done";

  // Come sta la pagina davvero: senza bordi Adatta diventa Riempi, per l'anteprima e per le miniature
  const fit = effectiveFit(draft.fit, print.borderless);
  const order = draft.list ? chosenPages(draft.list) : [];
  // La pagina scelta vale per il documento in cui è stata scelta: un file nuovo
  // riparte dalla prima (un ritaglio non cambia documento)
  const { docKey } = draft;
  const [picked, setPicked] = useState<{ doc: PageDocument | null; page: number } | null>(null);
  const selected = picked && picked.doc === draft.docKey ? picked.page : null;
  const setSelected = (p: number) => setPicked({ doc: draft.docKey, page: p });
  // In modalità scansione l'anteprima mostra la pagina appena arrivata
  const scanMode = !!session;
  const { pages: docPages } = draft;
  useEffect(() => {
    if (scanMode && docKey && docPages) setPicked({ doc: docKey, page: docPages });
  }, [scanMode, docKey, docPages]);
  // Durante la stampa l'anteprima segue il foglio in lavorazione
  const printingPage = running && !tried ? (rs?.current?.page ?? null) : null;
  const page =
    printingPage ?? (selected !== null && draft.list?.order.includes(selected) ? selected : (order[0] ?? null));

  // Il ritaglio aperto su una pagina, finché il documento è quello e non si stampa
  const [cropping, setCropping] = useState<{ doc: PageDocument | null; page: number } | null>(null);
  const cropPage = cropping && cropping.doc === draft.docKey && !rs && draft.doc ? cropping.page : null;
  // La scansione dal vetro: appena il documento è aperto, il ritaglio sulla sua prima pagina
  const firstPage = order[0] ?? null;
  useEffect(() => {
    if (!cropFirst || !docKey || firstPage === null || rs) return;
    setCropping({ doc: docKey, page: firstPage });
    onCropFirst?.();
  }, [cropFirst, docKey, firstPage, rs, onCropFirst]);

  const save = useSaveCopy(draft, onSavePages, running);

  // La colonna durante la stampa: le pagine della stampa e com'è andata ognuna
  const marks =
    rs && info
      ? tried
        ? []
        : pageMarks(info.sheets, info.order, rs, !!halt || rs.phase === "failed")
      : null;

  // Un documento dell'archivio ha il suo nome, i file scelti dal Mac il loro
  const name = session ? SCAN_TITLE : rs && info ? fileName : (draft.name ?? documentName(draft.files));
  // Ferma per un avviso o in attesa della stampante: in alto si vede dove è arrivata
  const stopped =
    rs && halt ? pausedAt(rs) : rs && running && rs.busy && rs.current ? `in attesa alla ${sheetText(rs.current, rs)}` : null;
  const detail = session
    ? session.detail
    : rs && info
      ? [summaryText, stopped].filter(Boolean).join(" · ")
      : draft.error
        ? "Non si può stampare"
        : draft.counting && !draft.pages
          ? "Apro il file…"
          : [draft.pages && plural(draft.pages, "pagina", "pagine"), print.media && mediaShort(print.media), "dal Mac"]
              .filter(Boolean)
              .join(" · ");

  let center: ReactNode;
  if (session && (session.current !== null || !draft.doc)) {
    center = <ScanStage session={session} />;
  } else if (testDone && tried && rs) {
    center = (
      <div className={runCenter}>
        <DuplexCheck
          tried={tried.duplex}
          onSave={(setup) => {
            confirmDuplex(setup);
            run.dismiss();
          }}
          onRetry={(setup) => {
            if (setup) confirmDuplex(setup);
            run.dismiss();
            // La stessa carta e lo stesso colore della prova appena fatta:
            // non dipende dalle capacità, che potrebbero essere da rileggere
            run.startTestSheet({ ...tried, duplex: setup ?? tried.duplex });
          }}
          onClose={run.dismiss}
          blocked={blocked}
        />
      </div>
    );
  } else if (rs && running && rs.phase === "turn") {
    center = (
      <div className={runCenter}>
        <TurnSheets
          run={rs}
          fileName={fileName}
          summaryText={summaryText}
          canceling={run.canceling}
          onTurned={run.turned}
          onCancel={run.cancel}
        />
      </div>
    );
  } else {
    center = (
      <Preview
        doc={draft.doc}
        order={order}
        page={page}
        onPage={setSelected}
        media={print.media}
        borderless={print.borderless}
        fit={fit}
        onFit={draft.setFit}
        turns={draft.turns}
        onRotate={draft.rotate}
        locked={!!rs}
        following={running && !tried}
        onCrop={(p) => setCropping({ doc: draft.docKey, page: p })}
      />
    );
  }

  let side: ReactNode;
  if (rs && !testDone && !running) {
    side = (
      <RunResult
        run={rs}
        resumeSheet={run.resumeSheet}
        fileName={fileName}
        summaryText={summaryText}
        onAnother={() => {
          run.dismiss();
          draft.clear();
          onClose();
        }}
        onBack={run.dismiss}
        onResume={run.resume}
        blocked={blocked}
      />
    );
  } else if (rs && halt) {
    side = (
      <RunPaused
        run={rs}
        alert={halt}
        fileName={fileName}
        summaryText={summaryText}
        state={state}
        canceling={run.canceling}
        onCancel={run.cancel}
      />
    );
  } else if (rs && running) {
    side = (
      <RunProgress run={rs} fileName={fileName} summaryText={summaryText} canceling={run.canceling} onCancel={run.cancel} />
    );
  }

  return (
    <main
      ref={root}
      className={css({
        display: "grid",
        gridTemplateColumns: "148px minmax(0, 1fr) 340px",
        gridTemplateRows: "auto minmax(0, 1fr)",
        h: "100vh",
        minW: 0,
        overflow: "hidden",
      })}
    >
      <DocHead
        name={name}
        pdf={firstIsPdf(draft.files)}
        detail={detail}
        printing={running}
        // In modalità scansione le pagine si salvano con "Fatto"
        save={session ? undefined : save}
        onClose={onClose}
      />
      {cropPage !== null && (
        <CropStage
          doc={draft.doc}
          page={cropPage}
          position={order.includes(cropPage) ? `Pagina ${order.indexOf(cropPage) + 1} di ${order.length}` : `Pagina ${cropPage}`}
          turns={draft.turns[cropPage] ?? 0}
          onApply={async (jpeg) => {
            await draft.setCrop(cropPage, jpeg);
            setSelected(cropPage);
            setCropping(null);
          }}
          onCancel={() => setCropping(null)}
        />
      )}
      {/* Durante il ritaglio la colonna, l'anteprima e il pannello restano, nascosti: tengono il loro stato */}
      <div className={css({ display: cropPage === null ? "contents" : "none" })}>
        <PageStrip
          doc={draft.doc}
          list={draft.list}
          sheet={print.media}
          fit={fit}
          turns={draft.turns}
          current={page}
          onSelect={setSelected}
          onToggle={draft.toggle}
          onMove={draft.move}
          marks={marks}
          onAdd={onAdd}
          adding={draft.counting && !!draft.pages}
          addError={draft.addError}
          scan={session ? { pending: session.current } : undefined}
        />
        {center}
        {session && scan ? (
          <ScanPanel scanner={scan.scanner} session={session} blocked={scan.blocked} />
        ) : side ? (
          <aside aria-label="Pannello" className={css(panelRaw)}>
            {side}
          </aside>
        ) : (
          <PrintPanel
            caps={caps}
            print={print}
            borderlessLoading={borderless.loading}
            draft={draft}
            printerDown={!status && !!error}
            printerBusy={status?.state === "processing"}
            notice={
              <>
                <MovedCard state={state} />
                {stale && (
                  <p role="status" className={staleNote}>
                    {STALE_REPRINT}
                  </p>
                )}
              </>
            }
            blocked={blocked ?? (testDone ? "Prima rispondi alle domande sul foglio di prova." : undefined)}
            duplex={duplex}
            onPrint={(settings, choices, chosen) => {
              if (draft.files.length && draft.pages) {
                run.start({
                  files: draft.files,
                  name: draft.name ?? undefined,
                  pages: draft.pages,
                  order: chosen,
                  settings,
                  choices,
                  duplex,
                  fit: draft.fit,
                  turns: draft.turns,
                  crops: draft.crops,
                });
              }
            }}
            onTestSheet={(choices, color) => run.startTestSheet({ choices, color, duplex })}
            auto={autoPrint && onAutoPrint ? { ok: !!reopened && reopened.same === true && !print.stale, done: onAutoPrint } : undefined}
          />
        )}
      </div>
    </main>
  );
}

/**
 * "Salva in Documenti" con una pagina ritagliata: tutte le pagine del
 * documento, nell'ordine, diventano un documento nuovo "<nome> ritagliato".
 * Il documento aperto non cambia. Il risultato vale per il documento da cui è
 * partito: un altro documento non lo mostra.
 */
function useSaveCopy(
  draft: EditorDraft,
  onSavePages: Props["onSavePages"],
  printing: boolean,
): DocSave | undefined {
  const [saving, setSaving] = useState<PageDocument | null>(null);
  const [result, setResult] = useState<{ doc: PageDocument | null; text: string; error: boolean } | null>(null);
  // Un clic solo: il secondo, prima che React ridisegni il pulsante, non riparte
  const busy = useRef(false);
  const key = draft.docKey;
  if (Object.keys(draft.crops).length === 0 || !draft.doc) return undefined;
  const { files, name: docName, pages, pageJpegs } = draft;
  const onSave = () => {
    if (busy.current) return;
    if (pages !== null && pages > MAX_SAVED_PAGES) {
      setResult({ doc: key, text: `Si salvano al massimo ${MAX_SAVED_PAGES} pagine alla volta.`, error: true });
      return;
    }
    busy.current = true;
    setSaving(key);
    setResult(null);
    const name = croppedName(files, docName);
    void pageJpegs()
      .then(
        (jpegs) => onSavePages(name, CROP_DPI, jpegs),
        (e: unknown) => saveFailure(e),
      )
      .then((saved) => {
        setResult(
          typeof saved === "string"
            ? { doc: key, text: saved, error: true }
            : { doc: key, text: `Salvato in Documenti: ${saved.name}`, error: false },
        );
      })
      .finally(() => {
        busy.current = false;
        setSaving(null);
      });
  };
  return {
    saving: saving !== null && saving === key,
    result: result && result.doc === key ? result : null,
    disabled: printing,
    onSave,
  };
}

// Le viste della stampa nel pannello: schede piene, una sotto l'altra
const panelRaw = css.raw({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  minH: 0,
  overflowY: "auto",
  p: "20px",
  bg: "card",
  borderLeft: "1px solid {colors.divider}",
  "& section": { maxW: "none", boxShadow: "none", bg: "zone" },
});

const staleNote = css({
  m: 0,
  bg: "zone",
  borderRadius: "12px",
  p: "10px 12px",
  fontSize: "13px",
  lineHeight: 1.4,
  color: "error",
});

const runCenter = css({
  display: "flex",
  flexDirection: "column",
  gap: "18px",
  minW: 0,
  minH: 0,
  overflowY: "auto",
  bg: "zone",
  p: "32px",
  "& > section": { bg: "card" },
});
