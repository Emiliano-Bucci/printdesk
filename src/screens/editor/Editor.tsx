// L'editor (tavola cp/editor.html): ogni file si apre qui, a finestra intera.
// In alto la barra con il documento, a sinistra le pagine (124 px), al centro
// l'anteprima, a destra il pannello (320 px). La stampa in corso e i suoi avvisi restano nell'editor: il
// pannello mostra come va, la colonna quali pagine sono uscite. In modalità
// scansione (lotto 4) il pannello è quello della scansione (ScanPanel): le pagine arrivano
// dallo scanner, una dopo l'altra, in fondo alla colonna. Con "Fatto" vanno in
// un PDF in Documenti, e l'editor torna al pannello Stampa con quel documento.
// Il pannello ha le schede Stampa, Salva e Condividi: con la scheda scelta
// cambia solo il suo contenuto, e un altro documento riparte da Stampa.
// Un documento arrivato dal Mac mentre c'è un ritaglio non salvato aspetta:
// l'avviso sopra le schede lo dice, e lo apre a richiesta. Prima di perdere
// pagine scansionate o un ritaglio non salvati si chiede conferma.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ArchiveEntry } from "../../api";
import { TriangleAlert } from "lucide-react";
import { css } from "../../../styled-system/css";
import { ArrivedNotice } from "../../components/ArrivedNotice";
import { Band } from "../../components/Band";
import { MovedCard } from "../../components/MovedCard";
import { Question } from "../../components/Question";
import { Unfold } from "../../components/Reveal";
import { UndoNotice } from "../../components/UndoNotice";
import { describe, printNotice } from "../../lib/describe";
import { chosenPages } from "../../lib/pageRange";
import { effectiveFit, type PageDocument } from "../../lib/pages";
import { mediaShort } from "../../lib/printOptions";
import type { SavedPrinter } from "../../lib/storage";
import type { BorderlessState } from "../../lib/useBorderless";
import type { CapabilitiesState } from "../../lib/useCapabilities";
import { useDuplexSetup } from "../../lib/useDuplexSetup";
import type { DocumentPages, EditorDraft } from "../../lib/usePrintDraft";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import type { ScannerState } from "../../lib/useScanner";
import { documentName, type PrintRun } from "../../lib/usePrintRun";
import { usePrintSettings } from "../../lib/usePrintSettings";
import { plural } from "../../lib/words";
import { CropStage } from "./CropStage";
import { DocHead } from "./DocHead";
import { PageStrip } from "./PageStrip";
import { isOnePhoto, panel as panelStyle, PanelTabs, PrintPanel, TABS, type EditorTab } from "./panels/PrintPanel";
import { SavePanel, useDocSave, type DocSource, type OnSaved, type ReplacePages, type SavePages } from "./panels/SavePanel";
import { SharePanel, useDocShare } from "./panels/SharePanel";
import { lastOf, SCAN_TITLE, ScanPanel, ScanStage, useScanSession } from "./panels/ScanPanel";
import { Preview } from "./Preview";
import { underPreviewText } from "./parts";
import { RunCenter, RunSide, runView, useAnswers } from "./RunView";

/** Cosa ha aperto la domanda: Chiudi, «Apri in Documenti», il documento arrivato, «Fatto» dopo una stampa annullata */
type Ask = "close" | "documents" | "arrived" | "done";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  caps: CapabilitiesState;
  borderless: BorderlessState;
  run: PrintRun;
  draft: EditorDraft;
  /** Apre la scelta dei file da aggiungere in fondo */
  onAdd: () => void;
  /** Apre la scelta di un altro file da stampare: scelto, prende il posto di questo */
  onPick: () => void;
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
  /** Sostituisce le pagine di una scansione di Documenti: la voce aggiornata o il testo dell'errore */
  onReplacePages: ReplacePages;
  /** Il documento di Documenti aperto, finché i file dell'editor sono i suoi: si può sostituire */
  source?: DocSource;
  /** Un salvataggio della scheda Salva è riuscito, con i ritagli salvati */
  onSaved?: OnSaved;
  /**
   * Un documento arrivato dal Mac aspetta che il ritaglio sia salvato: c'è
   * l'avviso, e questa funzione lo apre lasciando il ritaglio (l'avviso chiede conferma)
   */
  onOpenArrived?: () => void;
  /** «Componi»: porta le pagine che si stampano, come si vedono, su un foglio da comporre */
  onCompose: (pages: Promise<DocumentPages>) => void;
  /** Chiudendo si perde un ritaglio non salvato né stampato: Chiudi chiede conferma */
  losesCrop?: boolean;
  /** Il documento è la scansione di una fotocopia, che non è in Documenti: con il ritaglio si perde anche lei */
  unsavedScan?: boolean;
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
  /** La scansione aperta è appena stata salvata con "Fatto": la fascia verde sopra l'anteprima */
  savedScan?: { name: string; onOpenDocuments: () => void };
}

/** Le impostazioni della stampa riaperta che la stampante non ha più, già cambiate (catalogo editor.md) */
const REPRINT_CHANGED = "Alcune impostazioni non ci sono più: le ho cambiate";
/** Non torna qualcos'altro (le pagine, il senza bordi che non si sa): niente è stato cambiato, si controlla */
const REPRINT_CHECK = "Alcune impostazioni non sono più disponibili: controlla prima di stampare";

export function Editor({
  printer,
  state,
  caps,
  borderless,
  run,
  draft,
  onAdd,
  onPick,
  onClose,
  blocked,
  autoPrint,
  onAutoPrint,
  onSavePages,
  onReplacePages,
  source,
  onSaved,
  onOpenArrived,
  onCompose,
  losesCrop,
  unsavedScan,
  cropFirst,
  onCropFirst,
  scan,
  savedScan,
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
  const view = runView(run, state, !session);
  const rs = view?.rs ?? null;
  const running = !!view?.running;
  const reopened = draft.reopened;
  const print = usePrintSettings(caps, borderless, !running && !blocked, reopened?.settings ?? null, draft.dropReopened, draft.files);
  // La stampa riaperta non torna tutta: impostazioni non più offerte, o pagine diverse
  // L'avviso resta finché una riga cambiata non è stata toccata
  const stale = !draft.error && (print.changed.size > 0 || (!!reopened && (print.stale || reopened.same === false)));
  const [duplex, confirmDuplex] = useDuplexSetup(printer);
  const info = run.info;
  const fileName = info?.fileName ?? "";
  const summaryText = info?.summary ?? "";
  const { halt, tried, testDone, stopped } = view ?? {};
  const [answers, setAnswers] = useAnswers();

  // Come sta la pagina davvero: senza bordi Adatta diventa Riempi, per l'anteprima e per le miniature
  const fit = effectiveFit(draft.fit, print.borderless);
  const order = session ? (session.pages?.order ?? []) : draft.list ? chosenPages(draft.list) : [];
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
    printingPage ?? (selected !== null && (session ? order : draft.list?.order)?.includes(selected) ? selected : (order[0] ?? null));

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

  const save = useDocSave(draft, print.media, source, onSavePages, onReplacePages, onSaved);
  const share = useDocShare(draft, print.media);
  // La scheda scelta vale per il documento in cui è stata scelta: un altro riparte da Stampa
  const [tabPick, setTabPick] = useState<{ doc: PageDocument | null; tab: EditorTab } | null>(null);
  const tab = tabPick && tabPick.doc === docKey ? tabPick.tab : "Stampa";

  // La colonna durante la stampa: le pagine della stampa e com'è andata ognuna
  const marks = view?.marks ?? null;

  // Un documento dell'archivio ha il suo nome, i file scelti dal Mac il loro
  const name = session ? SCAN_TITLE : rs && info ? fileName : (draft.name ?? documentName(draft.files));
  // Una foto sola dice i suoi pixel (cp/editor-foto.html)
  const photo = isOnePhoto(draft) ? draft.doc?.pixels : undefined;
  const detail = session
    ? session.detail
    : rs && info
      ? [summaryText, stopped].filter(Boolean).join(" · ")
      : draft.error
        ? "Non si può stampare"
        : draft.counting && !draft.pages
          ? "Apro il file…"
          : photo
            ? `1 foto, ${photo.width} × ${photo.height}`
            : [
                draft.pages && plural(draft.pages, "pagina", "pagine"),
                // Un documento di Documenti dice com'è salvato (cp/editor-salva.html), i file del Mac
                // la carta. Con altri file aggiunti non ha più il suo nome, e non è più quello
                ...(source && draft.name ? [source.format.toUpperCase(), "da Documenti"] : [print.media && mediaShort(print.media), "dal Mac"]),
              ]
                .filter(Boolean)
                .join(", ");

  // "Elimina pagina" in modalità scansione: si passa a quella dopo, o alla precedente se era l'ultima
  const deletePage = (p: number) => {
    const at = order.indexOf(p);
    const next = order[at + 1] ?? order[at - 1];
    session?.remove(p);
    if (next !== undefined) setSelected(next);
  };
  // Annulla: si torna a vedere la pagina rimessa. Se non ce ne sono altre da
  // rimettere l'avviso se ne va, e il fuoco passa alla sua miniatura
  const removed = session?.removed ?? [];
  const lastRemoved = lastOf(removed);
  const undoDelete = () => {
    if (!session || !lastRemoved) return;
    session.restore();
    setSelected(lastRemoved.page);
    if (removed.length > 1) return;
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true }));
  };

  // Prima di perdere qualcosa si chiede: chiudendo, le pagine scansionate non
  // salvate o un ritaglio; aprendo il documento arrivato, il ritaglio. Salvate
  // mentre la domanda è aperta, la domanda se ne va
  const scanned = session?.ready ?? 0;
  const loses = scanned > 0 || !!losesCrop;
  // Quale domanda: chiusa, resta quella finché il riquadro non è uscito
  const [question, setQuestion] = useState<{ for: Ask; open: boolean }>({ for: "close", open: false });
  const arrivedAsked = question.for === "arrived";
  const asking = question.open && cropPage === null && (arrivedAsked ? !!onOpenArrived : loses);
  // Annulla: il fuoco torna sul pulsante che ha aperto la domanda. Anche se se
  // ne va da sola, quando il fuoco era lì dentro
  const askedBy = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!question.open || asking) return;
    setQuestion({ ...question, open: false });
    const at = document.activeElement;
    if (at === document.body || at?.closest('[role="alertdialog"]')) askedBy.current?.focus({ preventScroll: true });
  }, [question, asking]);
  const ask = (what: Ask, button: HTMLElement) => {
    askedBy.current = button;
    setQuestion({ for: what, open: true });
  };
  const keep = () => {
    setQuestion({ ...question, open: false });
    askedBy.current?.focus({ preventScroll: true });
  };
  const lose = () => {
    setQuestion({ ...question, open: false });
    if (arrivedAsked) onOpenArrived?.();
    else if (question.for === "documents") savedScan?.onOpenDocuments();
    else if (question.for === "done") leave();
    else onClose();
  };
  const questionText = arrivedAsked
    ? unsavedScan
      ? "Il foglio scansionato e il suo ritaglio non sono in Documenti: aprendo l'altro documento si perdono."
      : "Il ritaglio non è salvato: aprendo l'altro documento si perde."
    : scanned === 0
      ? unsavedScan
        ? "Il foglio scansionato e il suo ritaglio non sono in Documenti: chiudendo si perdono."
        : "Il ritaglio non è salvato: chiudendo si perde. Il documento di partenza resta com'è."
      : scanned === 1
        ? "La pagina scansionata non è in Documenti: chiudendo si perde."
        : `Le ${scanned} pagine scansionate non sono in Documenti: chiudendo si perdono.`;

  let center: ReactNode;
  if (session && (session.current !== null || session.ready === 0)) {
    center = <ScanStage session={session} />;
  } else if (view?.takesCenter) {
    center = <RunCenter view={view} duplex={duplex} onDuplex={confirmDuplex} onAnswers={setAnswers} blocked={blocked} />;
  } else {
    center = (
      <div className={previewColumn}>
        {savedScan && !session && !rs && (
          <div className={css({ pt: "14px", px: "20px" })}>
            <Band
              roomy
              tone="verde"
              title="Salvata in Documenti"
              text={savedScan.name}
              secondary={[{ label: "Apri in Documenti", onClick: (button) => (loses ? ask("documents", button) : savedScan.onOpenDocuments()) }]}
            />
          </div>
        )}
        {draft.error && !session && !rs && (
          <div className={css({ pt: "14px", px: "20px" })}>
            <Band
              roomy
              tone="rosso"
              title={draft.files.length > 1 ? "Questi file non si possono stampare" : "Questo file non si può stampare"}
              text={draft.error}
              primary={{ label: "Scegli un altro file", onClick: onPick }}
            />
          </div>
        )}
        <Preview
          doc={draft.doc}
          order={order}
          page={page}
          excluded={draft.list ? draft.list.order.filter((p) => draft.list?.off.has(p)) : []}
          media={print.media}
          borderless={print.borderless}
          fit={fit}
          onFit={draft.setFit}
          turns={draft.turns}
          onRotate={draft.rotate}
          locked={!!rs}
          runText={rs ? underPreviewText(rs, !!halt) : undefined}
          running={running}
          onCrop={(p) => setCropping({ doc: draft.docKey, page: p })}
          onCompose={order.length > 0 ? () => onCompose(draft.pagesOf(order, print.media)) : undefined}
          scan={session ? { onDelete: deletePage, saving: session.saving } : undefined}
        />
      </div>
    );
  }

  // «Fatto» lascia il documento e torna alla Scrivania
  const leave = () => {
    run.dismiss();
    draft.clear();
    onClose();
  };
  const side = view && (
    <RunSide
      view={view}
      state={state}
      // La prova non è il documento, ma si fa per lui: il pannello dice il suo nome
      documentName={draft.name ?? documentName(draft.files)}
      answers={answers}
      onDone={(button) => (loses ? ask("done", button) : leave())}
      onBack={run.dismiss}
      onAnother={onPick}
      blocked={blocked}
    />
  );

  return (
    <main
      ref={root}
      className={css({
        position: "relative",
        display: "grid",
        // Colonna delle pagine, anteprima e pannello, come la tavola cp/editor.html
        gridTemplateColumns: "124px minmax(0, 1fr) 320px",
        gridTemplateRows: "auto minmax(0, 1fr)",
        h: "100vh",
        minW: 0,
        overflow: "hidden",
      })}
    >
      {cropPage === null ? (
        <DocHead name={name} detail={detail} printing={running} onClose={(button) => (loses ? ask("close", button) : onClose())} />
      ) : (
        <DocHead name={`Ritaglia la pagina ${cropPage}`} detail={name} printing={false} onClose={() => setCropping(null)} closeLabel="Annulla" />
      )}
      {cropPage !== null && (
        <CropStage
          doc={draft.doc}
          page={cropPage}
          position={order.includes(cropPage) ? `Pagina ${order.indexOf(cropPage) + 1} di ${order.length}` : `Pagina ${cropPage}`}
          turns={draft.turns[cropPage] ?? 0}
          sheet={print.media}
          onApply={async (jpeg, needed) => {
            if (!(await draft.setCrop(cropPage, jpeg, needed, print.media))) return;
            setSelected(cropPage);
            setCropping(null);
          }}
          onCancel={() => setCropping(null)}
        />
      )}
      {/* Durante il ritaglio la colonna, l'anteprima e il pannello restano, nascosti: tengono il loro stato */}
      <div className={css({ display: cropPage === null ? "contents" : "none" })}>
        {!testDone && (
          <PageStrip
            doc={draft.doc}
            list={session ? session.pages : draft.list}
            sheet={print.media}
            fit={fit}
            turns={draft.turns}
            current={page}
            onSelect={setSelected}
            onToggle={draft.toggle}
            onMove={session ? session.move : draft.move}
            marks={marks}
            ended={rs?.phase === "failed" || rs?.phase === "canceled"}
            onAdd={onAdd}
            adding={draft.counting && !!draft.pages}
            addError={draft.addError}
            scan={session ? { pending: session.current } : undefined}
          />
        )}
        {center}
        {session && scan ? (
          <ScanPanel scanner={scan.scanner} session={session} sheet={print.media} blocked={scan.blocked} />
        ) : side ? (
          <aside aria-label="Pannello" className={panelStyle}>
            {side}
          </aside>
        ) : (
          <aside aria-label="Pannello" className={panelStyle}>
            <Unfold open={!!onOpenArrived}>{onOpenArrived && (
                <ArrivedNotice
                  text="È arrivato un documento dal Mac. Salva il ritaglio o chiudi questo documento per aprirlo."
                  action="Apri il documento arrivato"
                  onAction={(button) => ask("arrived", button)}
                />
              )}</Unfold>
            <PanelTabs<EditorTab> label="Cosa fare col documento" tabs={TABS} current={tab} onChange={(t) => setTabPick({ doc: docKey, tab: t })} />
            {tab === "Salva" && <SavePanel save={save} />}
            {tab === "Condividi" && <SharePanel share={share} />}
            {/* Con un'altra scheda il pannello Stampa resta montato, nascosto: tiene il suo stato */}
            <PrintPanel
              hidden={tab !== "Stampa"}
              caps={caps}
              print={print}
              borderlessLoading={borderless.loading}
              draft={draft}
              printerDown={!status && !!error}
              printerBusy={status?.state === "processing"}
              inks={{
                black: status?.markers.find((m) => m.kind === "black")?.level ?? null,
                color: status?.markers.find((m) => m.kind === "color")?.level ?? null,
              }}
              notice={
                <>
                  <Unfold open={!!state.moved}>
                    <div className={css({ pb: "12px" })}>
                      <MovedCard state={state} />
                    </div>
                  </Unfold>
                  <Unfold open={stale}>
                    <p role="status" className={staleNote}>
                      <TriangleAlert size={16} strokeWidth={2} aria-hidden="true" className={css({ flex: "none" })} />
                      {print.changed.size > 0 ? REPRINT_CHANGED : REPRINT_CHECK}
                    </p>
                  </Unfold>
                </>
              }
              warning={status && printNotice(describe(status))}
              blocked={blocked}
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
          </aside>
        )}
      </div>
      <Question
        open={asking}
        title={arrivedAsked ? "Aprire il documento arrivato?" : "Chiudere senza salvare?"}
        text={questionText}
        confirm={arrivedAsked ? "Apri senza salvare" : "Chiudi senza salvare"}
        onCancel={keep}
        onConfirm={lose}
        from="above"
        className={arrivedAsked || question.for === "done" ? panelPlace : closePlace}
      />
      <UndoNotice
        text={!lastRemoved ? null : removed.length > 1 ? `${removed.length} pagine eliminate` : `Pagina ${lastRemoved.number} eliminata`}
        onUndo={undoDelete}
      />
    </main>
  );
}

// La domanda, sotto il pulsante che l'ha aperta: Chiudi (cp/scansione-chiudi.html), o in cima al pannello per i pulsanti che stanno lì
const closePlace = css({ left: "82px", top: "60px", zIndex: 12 });
const panelPlace = css({ right: "16px", top: "68px", zIndex: 12 });

// L'anteprima, con sopra la fascia della scansione salvata o del file che non si apre
const previewColumn = css({ display: "flex", flexDirection: "column", minW: 0, minH: 0, bg: "zone", "& > section": { flex: 1 } });

const staleNote = css({
  m: 0,
  mb: "12px",
  display: "flex",
  alignItems: "center",
  gap: "8px",
  bg: "band.ambra",
  border: "1px solid {colors.band.ambraBorder}",
  borderRadius: "10px",
  p: "9px 12px",
  fontSize: "13px",
  lineHeight: 1.4,
  color: "warningText",
});
