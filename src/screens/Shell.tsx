// La finestra della stampante scelta: la barra laterale (Scrivania,
// Documenti, Stampante), la barra del titolo con la pillola dello stato e la
// pagina a destra. L'editor (un file aperto, o in modalità scansione) si apre
// dai riquadri della Scrivania, a finestra intera, e così il foglio da comporre,
// anche dall'editor; il foglio Fotocopia sta sopra di lei. Stato, stampa e scansione restano vivi
// cambiando pagina. I file che arrivano dal Mac ("Apri con", «Stampa con
// PrintDesk») si aprono nell'editor come quelli scelti, oppure aspettano la
// fine della stampa, della copia o del ritaglio non salvato.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { css } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";
import type { ArchiveEntry, Endpoint, PrinterStatus, ScanSource } from "../api";
import { Dialog } from "../components/Reveal";
import { UndoNotice } from "../components/UndoNotice";
import { useTrash } from "../lib/useTrash";
import { Sidebar, type Place } from "../components/Sidebar";
import { StatusPill } from "../components/StatusPill";
import { FILE_ACCEPT } from "../lib/imageSize";
import { choicesFor } from "../lib/printOptions";
import { useNow } from "../lib/maintenanceTime";
import { isRunning } from "../lib/printRun";
import { printerKey, printerName, type SavedPrinter } from "../lib/storage";
import { readEntry, useArchive } from "../lib/useArchive";
import { useBorderless } from "../lib/useBorderless";
import { useCapabilities } from "../lib/useCapabilities";
import { useComposition } from "../lib/useComposition";
import { COPY_NAME, useCopy } from "../lib/useCopy";
import { nextPrinter, suggestPrinter, useNearby } from "../lib/useNearby";
import type { Printers } from "../lib/usePrinters";
import { useIncoming } from "../lib/useIncoming";
import { useCartridges } from "../lib/useCartridges";
import { usePrintDraft, type DocumentPages, type EditorDraft } from "../lib/usePrintDraft";
import { usePrinterDetails } from "../lib/usePrinterDetails";
import { usePrinterStatus, type PrinterStatusState } from "../lib/usePrinterStatus";
import { usePrintRun, type PrintRequest } from "../lib/usePrintRun";
import { openSaved, releaseSheets, useSavedSheets } from "../lib/useSavedSheets";
import { useScanner } from "../lib/useScanner";
import { AddPrinter } from "./AddPrinter";
import { CopySheet } from "./CopySheet";
import { COMPOSE_TILE, COPY_TILE, DeskScreen, PRINT_TILE, RESUME_BUTTON } from "./DeskScreen";
import { isComposed } from "../lib/documents";
import { DocumentsScreen, type OnOpenDocument } from "./DocumentsScreen";
import type { OnReprint } from "../lib/useReprint";
import { PrinterScreen } from "./PrinterScreen";
import { Compose } from "./compose/Compose";
import { Editor } from "./editor/Editor";
import type { DocSource } from "./editor/panels/SavePanel";
import { COMPOSE_BUTTON } from "./editor/Preview";
import { deskResume } from "./editor/RunResult";
import { resumeElsewhere } from "./editor/RunView";
import { namedPill, pagePill, statusView } from "../lib/statusView";

type Page = Place | "editor" | "componi";
/** Letto da meno di così, si sa che all'indirizzo c'è la stampante giusta */
const KNOWN_MS = 30_000;
/** L'editor e il foglio da comporre sono a finestra intera: si aprono da una pagina, e chiudendoli si torna lì */
const isFullWindow = (p: Page) => p === "editor" || p === "componi";

/** Il documento di Documenti aperto nell'editor, legato al primo dei suoi file */
const sourceOf = (entry: ArchiveEntry | undefined, file: File | undefined): (DocSource & { file: File }) | null =>
  entry && file ? { id: entry.id, kind: entry.kind ?? "scan", format: entry.format, file } : null;

/** La colonna accanto alla barra laterale: la barra del titolo e sotto la pagina */
const column = css({
  display: "grid",
  gridTemplateRows: "token(sizes.titleBar) minmax(0, 1fr)",
  minW: 0,
  minH: 0,
});

/**
 * La barra del titolo delle pagine con la barra laterale, alta 52 px accanto a
 * lei (`.bar` delle tavole), con la pillola al centro. Quella dell'editor è
 * nell'editor.
 */
const titleBar = css({
  position: "relative",
  zIndex: 10,
  bg: "titleBar",
  borderBottom: "1px solid {colors.divider}",
});

/** Resta montata cambiando stampante: il documento o il foglio aperto non si perde */
export function Shell(props: {
  printer: SavedPrinter;
  printers: Printers;
  onMoved: (p: SavedPrinter) => void;
  onManual: (target: Endpoint, status: PrinterStatus) => void;
}) {
  const archive = useArchive();
  const id = printerKey(props.printer);
  const stateRef = useRef<PrinterStatusState | null>(null);
  // Ogni stampa riuscita di un solo PDF o JPEG finisce in Documenti
  const run = usePrintRun(props.printer, archive.addPrint, () => {
    const status = stateRef.current?.status;
    return !!status && Date.now() - status.checkedAt < KNOWN_MS;
  });
  const printing = isRunning(run.state);
  // Il foglio che si compone, qui come il documento dell'editor: resta finché la sua stampa va avanti o si può riprendere
  const sheets = useComposition();
  const sheetsDoc = useSavedSheets(sheets, archive);
  const composed = !!run.info?.composed;
  const trash = useTrash(archive, composed && printing ? sheetsDoc.id : null);
  /** Dove si segue la stampa: l'editor, o il foglio da comporre se parte da lì */
  const jobPage: Page = composed ? "componi" : "editor";
  const jobPageRef = useRef(jobPage);
  jobPageRef.current = jobPage;
  const scanner = useScanner(props.printer);
  const scanning = scanner.phase !== null;
  // Durante una stampa o una scansione la stampante non si cambia, né a mano
  // né con il nuovo indirizzo ritrovato in rete: il lavoro si ferma, non si sposta
  // La fotocopia anche fra la scansione e la stampa (lo dice useCopy, più sotto)
  const [copying, setCopying] = useState(false);
  const locked = printing ? "Non durante una stampa" : scanning ? "Non durante una scansione" : copying ? "Non durante una fotocopia" : undefined;
  const [page, setPage] = useState<Page>("scrivania");
  const { state, learn } = useCartridges(props.printer, usePrinterStatus(props.printer, props.onMoved, !!locked), !!locked || page === "stampante");
  stateRef.current = state;
  // Dove è aperto l'elenco delle stampanti: le altre si cercano solo allora, e mai durante un lavoro
  const [switching, setSwitching] = useState<"pill" | "strip" | null>(null);
  const suggested = useMemo(
    () => (state.found.length > 0 ? suggestPrinter(props.printers.all, props.printer, state.found) : null),
    [state.found, props.printers.all, props.printer],
  );
  const caps = useCapabilities(props.printer, state.stranger ? "stranger" : state.status ? "here" : "unknown");
  const borderless = useBorderless(props.printer, state.stranger);
  const others = useNearby(props.printers.all, props.printer, (switching !== null || page === "stampante") && !locked);
  // «Aggiungi stampante», sopra qualunque pagina; chiusa, il fuoco torna da dove si è aperta
  const [adding, setAdding] = useState(false);
  const addedFrom = useRef<HTMLElement | null>(null);
  const openAdd = useCallback(() => {
    addedFrom.current = document.activeElement as HTMLElement | null;
    setAdding(true);
  }, []);
  const closeAdd = useCallback(() => {
    setAdding(false);
    if (addedFrom.current?.isConnected) addedFrom.current.focus({ preventScroll: true });
  }, []);
  // L'editor in modalità scansione: le sue pagine arrivano dallo scanner
  const [scanMode, setScanMode] = useState(false);
  // Il foglio Fotocopia, sopra la Scrivania: lasciandola si chiude
  const [copyOpen, setCopyOpen] = useState(false);
  useEffect(() => {
    if (page === "scrivania") return;
    setCopyOpen(false);
    setSwitching((at) => (at === "strip" ? null : at));
  }, [page]);
  const copyOpenRef = useRef(copyOpen);
  copyOpenRef.current = copyOpen;
  // La copia stampa con la carta della stampante: le capacità si chiedono
  // all'apertura del foglio, non durante una scansione (come l'editor)
  const { ensure: ensureCaps } = caps;
  useEffect(() => {
    if (copyOpen && !scanning) ensureCaps();
  }, [copyOpen, scanning, ensureCaps]);
  const copyChoices = useMemo(() => (caps.caps ? choicesFor(caps.caps) : null), [caps.caps]);
  // Qui e non nella pagina: un comando partito resta in vista tornandoci
  // Prima si sa chi risponde a quell'indirizzo: di un'altra stampante non si legge niente
  const details = usePrinterDetails(props.printer, page === "stampante" && !state.loading && !state.stranger);
  const answers = !!state.status;
  useEffect(() => {
    if (answers) learn(details.details);
  }, [answers, learn, details.details]);
  // Un pulsante dentro la pagina (un riquadro, "Cosa fare", "Dettagli") la
  // cambia: il focus va sul titolo della nuova, non sul body. Con la barra
  // laterale resta sulla voce. Solo se la pagina cambia davvero: sulla stessa
  // l'effetto non scatta, e il segnale resterebbe acceso per il clic dopo
  const focusTitle = useRef(false);
  const pageRef = useRef(page);
  pageRef.current = page;
  // Chi ha aperto l'editor o il foglio da comporre, per tornarci alla chiusura: il data-opener del
  // pulsante (il riquadro, "Riprendi dal foglio N"), detto da chi apre. Non dal
  // focus: WebKit non lo dà al pulsante cliccato, e il pulsante si ridisegna
  const openers = useRef<Partial<Record<Page, { from: Page; id: string }>>>({});
  const { close: closeSheets, load: loadSheets, flush: saveSheets } = sheetsDoc;
  const keepSheets = page === "componi" || composed;
  const keptSheets = useRef(keepSheets);
  useEffect(() => {
    const kept = keptSheets.current;
    keptSheets.current = keepSheets;
    if (kept && !keepSheets) closeSheets();
  }, [keepSheets, closeSheets]);
  const goInside = useCallback((p: Page, openedBy: string | null = null) => {
    if (p === pageRef.current) return setPage(p);
    focusTitle.current = true;
    // Tornando all'editor dal foglio aperto da lì, l'editor resta di chi l'aveva aperto
    const back = openers.current[pageRef.current]?.from === p;
    if (isFullWindow(p) && !back) openers.current[p] = openedBy ? { from: pageRef.current, id: openedBy } : undefined;
    setPage(p);
  }, []);
  // Un file scelto dal risultato di una stampa, o al posto di uno che non si
  // apre: la pagina resta l'editor, ma il pulsante premuto se ne va, e il focus va dove andrebbe aprendolo
  const [reopened, setReopened] = useState(0);
  const lastPage = useRef(page);
  useEffect(() => {
    const left = lastPage.current;
    lastPage.current = page;
    if (!focusTitle.current) return;
    focusTitle.current = false;
    // Solo tornando da dove si era aperta: con un altro file nell'editor, o dall'editor al foglio, non si è chiusa
    const opener = openers.current[left];
    if (left !== page && opener?.from === page) {
      const { id } = opener;
      openers.current[left] = undefined;
      const back = document.querySelector<HTMLElement>(`main [data-opener="${CSS.escape(id)}"]`);
      if (back) return back.focus({ preventScroll: true });
    }
    // Nell'editor: prima il titolo che chiede qualcosa (Gira i fogli), poi
    // quello del pannello (l'avviso, l'avanzamento), poi il nome del file
    const heading =
      document.querySelector<HTMLElement>("main [data-focus-first]") ??
      document.querySelector<HTMLElement>("main aside h2") ??
      document.querySelector<HTMLElement>("main h2") ??
      document.querySelector<HTMLElement>("main");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [page, reopened]);
  const canChoose = !printing;
  // Un file nuovo vuol dire passare ad altro: il risultato della stampa di prima
  // (e la sua ripresa) se ne va, così «Riprendi» non ristampa il file vecchio
  const runRef = useRef(run);
  runRef.current = run;
  /** Il file aperto non si può stampare: la sua fascia ha «Scegli un altro file» */
  const unreadable = useRef(false);
  // Il riquadro che ha chiesto il file (non un file trascinato)
  const choosingFrom = useRef<string | null>(null);
  const onChosen = useCallback(() => {
    if (pageRef.current === "editor" && (runRef.current.state || unreadable.current)) {
      focusTitle.current = true;
      setReopened((n) => n + 1);
    }
    runRef.current.dismiss();
    goInside("editor", choosingFrom.current);
    choosingFrom.current = null;
  }, [goInside]);
  // Il foglio Fotocopia è modale: sotto non si trascinano file. In modalità
  // scansione le pagine arrivano dallo scanner, non dal Mac
  const draft = usePrintDraft({ enabled: canChoose && !adding && !copyOpen && !scanMode && page !== "componi", onChosen });
  unreadable.current = !!draft.error;
  const onSearch = locked ? undefined : openAdd;
  // Un solo campo per scegliere il file: il riquadro "Stampa un file" e ⌘O lo
  // aprono tutti e due. Un altro aggiunge file al documento aperto
  const input = useRef<HTMLInputElement>(null);
  const addInput = useRef<HTMLInputElement>(null);
  const canChooseRef = useRef(canChoose);
  // Scelta annullata: il prossimo file (anche trascinato) non viene dal riquadro.
  // «cancel» sul campo file non ha un prop React tipizzato
  useEffect(() => {
    const field = input.current;
    if (!field) return;
    const forget = () => {
      choosingFrom.current = null;
    };
    field.addEventListener("cancel", forget);
    return () => field.removeEventListener("cancel", forget);
  }, []);
  canChooseRef.current = canChoose;
  // Ristampa così: il file riaperto che parte da solo. Vale solo per quel
  // file: un altro file, o uscire dall'editor prima che parta, la annulla
  // e per la stampante con cui si è chiesto: cambiandola non parte sull'altra
  const [autoFile, setAutoFile] = useState<{ file: File; printer: string } | null>(null);
  const { open: openReprint } = draft;
  const reprint = useCallback<OnReprint>(
    ({ file, record }, auto, openedBy) => {
      if (!canChooseRef.current) return false;
      runRef.current.dismiss();
      openReprint(file, record);
      setAutoFile(auto ? { file, printer: id } : null);
      goInside("editor", openedBy);
      return true;
    },
    [openReprint, goInside, id],
  );
  useEffect(() => {
    if (page !== "editor") setAutoFile(null);
  }, [page]);
  // Apri in Documenti e sulla Scrivania, e "Fammela vedere prima"
  // della fotocopia: i file del documento (read_document) nell'editor, con il
  // suo nome. Se non si leggono, il motivo va a chi ha chiesto (`tell`) e la
  // pagina resta com'è. Una lettura alla volta
  const { openArchived } = draft;
  const { report } = archive;
  // La stampante ne fa una alla volta: la porta di stampa non regge due lavori
  const reprintOff = printing ? "Non durante una stampa" : undefined;
  const reading = useRef(false);
  // La scansione dal vetro della fotocopia da aprire nel ritaglio: il suo
  // primo file, finché l'editor non apre il ritaglio o non si va altrove
  const [cropFile, setCropFile] = useState<File | null>(null);
  // La scansione della fotocopia ("Fammela vedere prima"), finché resta aperta
  // nell'editor: il suo primo file. Stampata da lì, non va in Documenti
  const [copyFile, setCopyFile] = useState<File | null>(null);
  // Il documento di Documenti aperto nell'editor (Apri, una scansione
  // salvata con "Fatto"), finché i file dell'editor sono i suoi: il suo primo
  // file, con id, tipo e formato della voce. La scheda Salva può sostituirlo
  const [archived, setArchived] = useState<(DocSource & { file: File }) | null>(null);
  const entriesRef = useRef(archive.entries);
  entriesRef.current = archive.entries;
  const draftFiles = useRef(draft.files);
  draftFiles.current = draft.files;
  const readInto = useCallback(
    async (id: string, openedBy: string | null, tell: (error: string) => void, crop = false, copy = false) => {
      if (reading.current) return;
      reading.current = true;
      const from = pageRef.current;
      const doc = await readEntry(id).finally(() => {
        reading.current = false;
      });
      if (typeof doc === "string") return tell(doc);
      // Nel frattempo si è passati ad altro, o è partita una stampa: non si apre
      if (pageRef.current !== from || !canChooseRef.current) return;
      runRef.current.dismiss();
      openArchived(doc.files, copy ? COPY_NAME : doc.name);
      setCropFile(crop ? (doc.files[0] ?? null) : null);
      setCopyFile(copy ? (doc.files[0] ?? null) : null);
      // La scansione della fotocopia non è in Documenti: non si sostituisce
      setArchived(copy ? null : sourceOf(entriesRef.current?.find((e) => e.id === id), doc.files[0]));
      goInside("editor", openedBy);
    },
    [openArchived, goInside],
  );
  /** Con un altro foglio la stampa di quello di prima se ne va; quella dell'editor da riprendere resta, finché non si stampa */
  const dropSheetsRun = useCallback(() => {
    if (runRef.current.info?.composed) runRef.current.dismiss();
  }, []);
  /** Un foglio composto, nella sua schermata: come readInto */
  const readSheets = useCallback(
    async (id: string, openedBy: string) => {
      reading.current = true;
      const from = pageRef.current;
      const opened = await openSaved(id).finally(() => {
        reading.current = false;
      });
      if (typeof opened === "string") return report(opened);
      if (pageRef.current !== from || !canChooseRef.current) return releaseSheets(opened.sources);
      dropSheetsRun();
      loadSheets(opened);
      goInside("componi", openedBy);
    },
    [report, loadSheets, dropSheetsRun, goInside],
  );
  const openDocument = useCallback<OnOpenDocument>(
    async (id, openedBy) => {
      // Durante una stampa il documento non cambia: l'editor mostra la stampa
      if (!canChooseRef.current) return goInside(jobPageRef.current, openedBy);
      if (reading.current) return;
      report(null);
      const entry = entriesRef.current?.find((e) => e.id === id);
      await (entry && isComposed(entry) ? readSheets(id, openedBy) : readInto(id, openedBy, report));
    },
    [readInto, readSheets, report, goInside],
  );
  useEffect(() => {
    if (page !== "editor") setCropFile(null);
  }, [page]);
  // "Fammela vedere prima": la scansione temporanea nell'editor, con il nome
  // della copia e dal vetro con il ritaglio aperto. Se non si legge, il motivo
  // torna alla copia, che lo mostra nel foglio
  const openCopy = useCallback(
    (id: string, source: ScanSource) =>
      readInto(
        id,
        COPY_TILE,
        (error) => {
          throw new Error(error);
        },
        source === "platen",
        true,
      ),
    [readInto],
  );
  const copy = useCopy(scanner, run, copyChoices, openCopy);
  const { busy: copyBusy, clear: clearCopy } = copy;
  useLayoutEffect(() => setCopying(copyBusy), [copyBusy]);
  const copyPrinted = copy.outcome?.kind === "printed";
  // La copia che scansiona o stampa (anche partita, prima che il giro dica a
  // che punto è): il foglio si può chiudere e lei continua
  const copyWorking = copyBusy || (copyPrinted && (!run.state || printing));
  // La copia stampata lascia il posto: il suo esito non resta nell'editor né sulla Scrivania
  const { dismiss: dismissRun } = run;
  const forgetCopy = useCallback(() => {
    if (copyPrinted) dismissRun();
    clearCopy();
  }, [copyPrinted, dismissRun, clearCopy]);
  // Riaperto durante la copia, il foglio la mostra a che punto è
  const openCopySheet = useCallback(() => {
    if (!copyWorking) forgetCopy();
    setCopyOpen(true);
  }, [copyWorking, forgetCopy]);
  // Chiuso il foglio, il focus torna sul riquadro che l'ha aperto
  const closeCopy = useCallback(() => {
    document.querySelector<HTMLElement>(`main [data-opener="${COPY_TILE}"]`)?.focus({ preventScroll: true });
    if (!copyWorking) forgetCopy();
    setCopyOpen(false);
  }, [copyWorking, forgetCopy]);
  // La copia finita (o annullata) a foglio chiuso: la pillola torna allo stato
  // della stampante. Una copia non riuscita resta, finché non si riapre il foglio
  const copyRunPhase = copyPrinted ? run.state?.phase : undefined;
  useEffect(() => {
    if (!copyOpen && (copyRunPhase === "done" || copyRunPhase === "canceled")) forgetCopy();
  }, [copyOpen, copyRunPhase, forgetCopy]);
  const anotherCopy = useCallback(() => {
    dismissRun();
    clearCopy();
  }, [dismissRun, clearCopy]);
  // Finché la scansione della copia è aperta nell'editor, la sua stampa non va in Documenti
  const copyDoc = copyFile !== null && draft.files[0] === copyFile;

  // I file arrivati dal Mac: si aprono subito se si può, altrimenti aspettano
  // qui. Uno arrivato dopo prende il posto di quello che aspetta
  const [arrived, setArrived] = useState<File[] | null>(null);
  useIncoming(setArrived);
  // I ritagli dell'ultimo salvataggio riuscito della scheda Salva: un
  // ritaglio dopo quello non è salvato, e un documento arrivato non lo butta
  const [savedCrops, setSavedCrops] = useState<EditorDraft["crops"] | null>(null);
  const unsavedCrop = Object.keys(draft.crops).length > 0 && draft.crops !== savedCrops;
  // I ritagli usciti tutti con una stampa finita: chiudendo dopo, non si
  // chiede niente. Annullata o fallita, il ritaglio resta da salvare
  const [printedCrops, setPrintedCrops] = useState<EditorDraft["crops"] | null>(null);
  // `order` è quello della stampa del documento: una finita con un altro (un foglio composto, una copia, la prova del
  // fronte/retro) non è la sua
  const cropsInRun = useRef<{ crops: EditorDraft["crops"]; order: readonly number[] } | null>(null);
  const printedOrder = run.state?.phase === "done" ? run.info?.order : undefined;
  useEffect(() => {
    if (printedOrder && cropsInRun.current?.order === printedOrder) setPrintedCrops(cropsInRun.current.crops);
  }, [printedOrder]);
  const cropAtRisk = unsavedCrop && draft.crops !== printedCrops;
  const scanPages = scanMode && (scanning || draft.files.length > 0);
  // Una stampa, una copia, una scansione con le sue pagine o «Aggiungi
  // stampante» non si interrompono, né il foglio che si sta componendo;
  // un ritaglio non salvato aspetta l'utente
  const busyElsewhere = !canChoose || adding || copyBusy || scanning || scanPages || page === "componi";
  const arrivedWaits = busyElsewhere || unsavedCrop;
  const { choose } = draft;
  const openArrived = useCallback(() => {
    if (!arrived) return;
    runRef.current.dismiss();
    setScanMode(false);
    choose(arrived);
    setArrived(null);
    goInside("editor");
  }, [arrived, choose, goInside]);
  /** Il foglio da comporre è stato aperto con «Componi» dell'editor */
  const fromEditor = useRef(false);
  const { clear: clearDraft } = draft;
  // Andati altrove, il documento da cui si era partiti si chiude, come lasciando l'editor. Prima dell'effetto
  // qui sotto, che può aprire un documento arrivato
  useEffect(() => {
    if (page === "componi" || !fromEditor.current) return;
    fromEditor.current = false;
    if (page !== "editor") clearDraft();
  }, [page, clearDraft]);
  // La stampa del foglio ha preso il posto di quella da riprendere: il suo documento non serve più
  useEffect(() => {
    if (composed && !fromEditor.current) clearDraft();
  }, [composed, clearDraft]);
  useEffect(() => {
    if (arrived && !arrivedWaits) openArrived();
  }, [arrived, arrivedWaits, openArrived]);
  const editorRun = {
    ...run,
    start: (request: PrintRequest) => {
      // Una pagina ritagliata ma esclusa non è uscita
      const allOut = Object.keys(draft.crops).every((n) => request.order.includes(Number(n)));
      cropsInRun.current = allOut ? { crops: draft.crops, order: request.order } : null;
      return run.start(copyDoc ? { ...request, archive: false } : request);
    },
  };
  const cropFirst = cropFile !== null && draft.files[0] === cropFile;
  const croppedFirst = useCallback(() => setCropFile(null), []);
  const autoPrint = autoFile?.printer === id && draft.files.length === 1 && draft.files[0] === autoFile.file;
  const autoPrinted = useCallback(() => setAutoFile(null), []);
  const pick = useCallback(() => {
    // Sul foglio da comporre ⌘O aggiunge un file al foglio (Compose)
    if (canChooseRef.current && !copyOpenRef.current && pageRef.current !== "componi") input.current?.click();
  }, []);
  // Stampa un file: prima la scelta del file, e l'editor solo quando c'è
  // (onChange del campo); annullata la scelta, si resta dov'eri. Durante una
  // stampa porta all'editor, dove si vede come va
  const openPrint = useCallback(() => {
    if (!canChooseRef.current) return goInside(jobPageRef.current, PRINT_TILE);
    choosingFrom.current = PRINT_TILE;
    pick();
  }, [pick, goInside]);
  // Chiudi: la stampa in corso continua, e il documento resta per quando si torna.
  // Così anche una stampa fallita che si può riprendere: la Scrivania la offre.
  // Altrimenti il documento si chiude, col risultato dell'ultima
  const resumable = run.state?.phase === "failed" && run.resumeSheet !== null;
  // Con un'altra stampante il risultato di prima se ne va: è uscito dall'altra, e il foglio di prova parlava di lei.
  // Una stampa da riprendere resta, e aspetta la sua
  const shownFor = useRef(id);
  const keepsRun = resumable && !run.info?.testSheet;
  useEffect(() => {
    if (shownFor.current === id) return;
    shownFor.current = id;
    // Chiesta all'altra: non parte neanche tornando a lei
    setAutoFile(null);
    if (keepsRun) return;
    forgetCopy();
    dismissRun();
  }, [id, keepsRun, forgetCopy, dismissRun]);
  // La fascia della Scrivania per la stampa da riprendere: il file, quanto è uscito e il pulsante
  const resumeBand = resumable && run.state ? deskResume(run.state) : null;
  const deskResumable = resumeBand ? { name: run.info?.fileName ?? "", title: run.info?.testSheet ? "non è finito" : "non è finita", ...resumeBand } : null;
  const leaveEditor = useCallback((to: Page) => {
    // Le pagine della modalità scansione si lasciano qui (le toglie l'effetto
    // più sotto): la stampa in corso, se c'è, è di un altro documento
    if (scanMode) return goInside(to);
    if (!printing && !resumable) {
      run.dismiss();
      draft.clear();
    }
    goInside(to);
  }, [scanMode, printing, resumable, run, draft, goInside]);
  const closeEditor = useCallback(() => leaveEditor("scrivania"), [leaveEditor]);
  // Lo stesso per il foglio da comporre, dopo averlo salvato; la stampa di un altro documento resta com'è
  const leaveSheets = (to: Page) => {
    setLeaving(null);
    const { info, state: now, resumeSheet, dismiss } = runRef.current;
    if (info?.composed && !isRunning(now) && !(now?.phase === "failed" && resumeSheet !== null)) dismiss();
    goInside(to);
  };
  /** Si sta lasciando il foglio: dove si va, e se non si è salvato (`failed`: si chiede cosa fare). null anche se si sceglie di restare */
  const [leaving, showLeaving] = useState<{ to: Page; failed: boolean } | null>(null);
  const leavingRef = useRef(leaving);
  const setLeaving = (next: typeof leaving) => {
    leavingRef.current = next;
    showLeaving(next);
  };
  const saveAndLeave = async (to: Page) => {
    // Riprovando la domanda resta aperta
    const mine = { to, failed: leavingRef.current?.failed ?? false };
    setLeaving(mine);
    // Un ritaglio ancora aperto entra nel foglio, e si salva con lui
    flushSync(() => sheets.endCrop(true));
    const saved = await saveSheets();
    // Nel frattempo si è scelto di restare, o c'è stato un altro clic
    if (leavingRef.current !== mine || pageRef.current !== "componi") return;
    if (saved) leaveSheets(to);
    else setLeaving({ to, failed: true });
  };
  // Con la domanda aperta il salvataggio può riuscire da solo (arriva la carta, e si riprova): si va dove si voleva
  const savedMeanwhile = !!leaving?.failed && sheetsDoc.status === "saved";
  useEffect(() => {
    if (savedMeanwhile && leavingRef.current) leaveSheets(leavingRef.current.to);
  });
  // Con la sua stampa in corso o da riprendere il foglio si chiude sulla Scrivania, e il documento da cui era partito
  // con lui: se ha un ritaglio non salvato prima si chiede. Altrimenti si torna al documento, che l'editor mostrerebbe
  // coperto dalla stampa del foglio
  const sheetsRun = composed && (printing || resumable);
  const [cropAsked, setCropAsked] = useState(false);
  const closeSheet = () => void saveAndLeave(fromEditor.current && !sheetsRun ? "editor" : "scrivania");
  const askCrop = cropAsked && sheetsRun && cropAtRisk;
  useEffect(() => {
    if (cropAsked && !askCrop) setCropAsked(false);
  }, [cropAsked, askCrop]);
  /** Il foglio aperto nel Cestino, con la sua stampa da riprendere se c'è. Finché si salva il foglio è fermo */
  const [removing, setRemoving] = useState(false);
  const trashSheet = async () => {
    // Un ritaglio ancora aperto entra nel foglio, che dal Cestino torna com'era
    flushSync(() => {
      setRemoving(true);
      sheets.endCrop(true);
    });
    const doc = await sheetsDoc.discard(() => pageRef.current === "componi" && !(runRef.current.info?.composed && isRunning(runRef.current.state)));
    setRemoving(false);
    // Non salvato: resta aperto, con il motivo sopra il foglio
    if (!doc) return;
    trash.move(doc);
    if (runRef.current.info?.composed) runRef.current.dismiss();
    // Tolta la stampa del foglio, il documento da cui si era partiti non è più coperto
    goInside(fromEditor.current ? "editor" : "scrivania");
  };
  /** Un foglio nuovo, dalla Scrivania; con la stampa di un foglio in corso o da riprendere porta lì, dove si vede come va */
  const newSheets = (openedBy: string) => {
    if (!composed || !(printing || resumable)) {
      dropSheetsRun();
      closeSheets();
    }
    goInside("componi", openedBy);
  };
  // «Componi» nell'editor: il documento resta com'è, e chiudendo il foglio ci si torna
  const [bringing, setBringing] = useState<Promise<DocumentPages> | null>(null);
  const brought = useCallback(() => setBringing(null), []);
  const composePages = (pages: Promise<DocumentPages>) => {
    setBringing(pages);
    fromEditor.current = true;
    newSheets(COMPOSE_BUTTON);
  };
  // Salvate le pagine con "Fatto", la modalità scansione finisce e l'editor
  // resta aperto con il documento salvato
  const [savedScan, setSavedScan] = useState<{ name: string; file: File } | null>(null);
  const leaveScanMode = useCallback((entry: ArchiveEntry) => {
    const file = draftFiles.current[0];
    setScanMode(false);
    setArchived(sourceOf(entry, file));
    setSavedScan(file ? { name: entry.name, file } : null);
  }, []);
  // Lasciato l'editor, la modalità scansione finisce: la scansione in corso si
  // ferma e le pagine non salvate se ne vanno
  const { cancel: cancelScan } = scanner;
  useEffect(() => {
    if (page === "editor" || !scanMode) return;
    cancelScan();
    clearDraft();
    setScanMode(false);
  }, [page, scanMode, cancelScan, clearDraft]);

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

  const runName = run.info?.fileName ?? "";
  const care = details.run && (details.run.phase === "running" || details.run.phase === "unsure") ? details.run : null;
  // I minuti e la barra di pillola, titolo e riga: un solo orologio. Si rinfrescano ogni 5 secondi, solo durante la manutenzione
  const now = useNow(care !== null, 5000);
  const view = statusView(state, { state: run.state, fileName: runName, copy: runName === COPY_NAME }, scanner.phase, {
    copyScan: copyBusy,
    maintenance: care?.command ?? null,
    maintenanceTime: care && { since: care.since, until: care.until, now: Math.max(now, care.since) },
  });
  // Il riquadro Scansiona, "Vai a Scansione" di Documenti e "Scansiona" della
  // scheda della stampante: l'editor in modalità scansione, con un documento
  // nuovo. Durante una stampa porta all'editor con la stampa, come "Stampa un file"
  const toScan = () => {
    if (!canChooseRef.current) return goInside(jobPage);
    run.dismiss();
    draft.clear();
    setScanMode(true);
    goInside("editor");
  };
  // L'editor e il foglio da comporre sono a finestra intera: niente barra
  // laterale, e la barra del titolo (con Chiudi, nome e dettaglio) è la loro
  const fullWindow = isFullWindow(page);
  const side = fullWindow ? "0px" : token.var("sizes.sidebar");

  // Tolta quella in uso si passa a un'altra, meglio se risponde; senza, App torna alla ricerca
  const forget = () => {
    const next = nextPrinter(others);
    // Senza la sua stampante non si riprende più: la domanda l'ha detto. Il documento era aperto solo per riprendere
    if (deskResumable && !run.elsewhere) {
      run.dismiss();
      draft.clear();
    }
    if (next) props.printers.use(next);
    props.printers.forget(id);
  };
  // L'elenco è lo stesso nella pillola e nella fascia della Scrivania
  const switcher = {
    active: props.printer,
    others,
    onUse: (p: SavedPrinter) => props.printers.use(p),
    onAdd: openAdd,
    // A finestra intera non si lascia il documento (si esce con Chiudi); nella sua pagina ci si è già
    onDetails: fullWindow || page === "stampante" ? undefined : () => goInside("stampante"),
    locked,
  };
  const ownName = props.printer.name || props.printers.all.length > 1 ? printerName(props.printer) : undefined;
  let content: ReactNode;
  switch (page) {
    case "editor":
      content = (
        <Editor
          printer={props.printer}
          state={state}
          caps={caps}
          borderless={borderless}
          run={editorRun}
          draft={draft}
          onAdd={() => canChooseRef.current && addInput.current?.click()}
          onPick={pick}
          onClose={closeEditor}
          // Stampa e scansione non vanno insieme: la stampante ne fa una alla volta
          blocked={scanning ? "Non durante una scansione" : undefined}
          autoPrint={autoPrint}
          onAutoPrint={autoPrinted}
          onSavePages={archive.savePages}
          onReplacePages={archive.replacePages}
          source={archived && draft.files[0] === archived.file ? archived : undefined}
          onSaved={setSavedCrops}
          onCompose={composePages}
          // Solo il ritaglio non salvato fa aspettare il documento arrivato a
          // editor aperto: dopo la conferma lo si può aprire lasciando il ritaglio
          onOpenArrived={arrived && unsavedCrop && !busyElsewhere ? openArrived : undefined}
          // Durante una stampa, o con una da riprendere, Chiudi tiene il documento
          losesCrop={cropAtRisk && !printing && !resumable}
          // La scansione di una fotocopia non è in Documenti: chiudendo si perde anche lei
          unsavedScan={copyDoc}
          cropFirst={cropFirst}
          onCropFirst={croppedFirst}
          scan={scanMode ? { scanner, blocked: printing ? "Non durante una stampa" : undefined, onSaved: leaveScanMode } : undefined}
          savedScan={
            savedScan && draft.files[0] === savedScan.file
              ? { name: savedScan.name, onOpenDocuments: () => leaveEditor("documenti") }
              : undefined
          }
        />
      );
      break;
    case "componi":
      content = (
        <Compose
          work={sheets}
          saved={sheetsDoc}
          leaving={!!leaving}
          unsaved={leaving?.failed ? { onStay: () => setLeaving(null), onRetry: () => saveAndLeave(leaving.to), onLeave: () => leaveSheets(leaving.to) } : null}
          printer={props.printer}
          run={run}
          archive={archive}
          scanner={scanner}
          caps={caps}
          borderless={borderless}
          state={state}
          // La sua stampa si vede qui: non è lei a fermarlo
          blocked={composed && printing ? undefined : locked}
          bringing={bringing}
          onBrought={brought}
          arrived={arrived ? { files: arrived, onTaken: () => setArrived((now) => (now === arrived ? null : now)) } : null}
          replaces={!composed && resumable ? run.info?.fileName : undefined}
          lostCrop={{
            open: askCrop,
            text: copyDoc
              ? "Il foglio scansionato e il suo ritaglio non sono in Documenti: chiudendo ora si perdono. A stampa finita, Chiudi riporta lì."
              : "Il ritaglio del documento di partenza non è salvato: chiudendo ora si perde. A stampa finita, Chiudi riporta lì.",
            onStay: () => setCropAsked(false),
            onLeave: () => {
              setCropAsked(false);
              closeSheet();
            },
          }}
          onClose={() => (fromEditor.current && sheetsRun && cropAtRisk ? setCropAsked(true) : closeSheet())}
          onTrash={() => void trashSheet()}
          removing={removing}
          under={adding}
        />
      );
      break;
    case "documenti":
      content = (
        <DocumentsScreen
          archive={archive}
          onScan={toScan}
          onPrint={openPrint}
          onReprint={reprint}
          onOpen={openDocument}
          reprintOff={reprintOff}
          trash={trash}
        />
      );
      break;
    case "stampante":
      content = (
        <PrinterScreen
          printer={props.printer}
          state={state}
          view={view}
          onScan={toScan}
          switcher={{ ...switcher, pill: view.pill }}
          onRename={(name) => props.printers.rename(id, name)}
          onForget={forget}
          resumable={!!deskResumable && !run.elsewhere}
          onSearch={onSearch}
          onManual={props.onManual}
          locked={locked}
          details={details}
          now={now}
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
          onCopy={openCopySheet}
          onScan={toScan}
          onCompose={() => newSheets(COMPOSE_TILE)}
          onDocuments={() => goInside("documenti")}
          onEdit={openDocument}
          onReprint={reprint}
          trash={trash}
          reprintOff={reprintOff}
          // Con una stampa in corso il suo avviso è dove la si segue
          onTrouble={() => goInside(printing ? jobPage : "stampante")}
          change={{ ...switcher, pill: view.pill, open: switching === "strip", setOpen: (open) => setSwitching(open ? "strip" : null) }}
          suggested={suggested}
          resumable={deskResumable}
          onResume={() => {
            goInside(jobPage, RESUME_BUTTON);
            if (deskResumable?.auto) run.resume();
          }}
          resumeOff={scanning ? "Puoi riprendere quando la scansione è finita." : resumeElsewhere(run)}
          onDismissResume={() => {
            run.dismiss();
            draft.clear();
            // La fascia se ne va con il suo pulsante: il focus passa a «Scegli un file»
            document.querySelector<HTMLElement>(`main [data-opener="${PRINT_TILE}"]`)?.focus({ preventScroll: true });
          }}
        />
      );
  }

  return (
    <div
      className={css({ display: "grid", h: "100vh", overflow: "hidden" })}
      style={{ gridTemplateColumns: fullWindow ? "minmax(0, 1fr)" : `${side} minmax(0, 1fr)` }}
    >
      <input
        ref={input}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          // Una stampa partita mentre la finestra era aperta: il file non si cambia
          if (files.length && canChooseRef.current) {
            draft.choose(files);
            onChosen();
          }
          e.target.value = ""; // lo stesso file si può riscegliere
        }}
      />
      <input
        ref={addInput}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        hidden
        aria-label="Aggiungi un file"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length && canChooseRef.current) draft.add(files);
          e.target.value = "";
        }}
      />
      {!fullWindow && <Sidebar current={page} go={setPage} documents={archive.entries?.length ?? 0} />}
      {/* Al centro della barra del titolo, nello spazio accanto alla barra laterale */}
      <StatusPill
        {...switcher}
        view={{ ...view, pill: namedPill(fullWindow ? view.pill : pagePill(view), ownName) }}
        open={switching === "pill"}
        setOpen={(open) => setSwitching(open ? "pill" : null)}
        wide={!fullWindow}
        onOpenJob={() => (page === "componi" && jobPage !== page ? void saveAndLeave(jobPage) : goInside(jobPage))}
        // Metà finestra più metà barra: lo spostamento quando l'editor prende
        // la finestra intera è una trasformazione, che arriva con il cambio di pagina
        style={{ left: "50%", transform: `translateX(calc(-50% + ${side} / 2))` }}
      />
      {fullWindow ? (
        content
      ) : (
        <div className={column}>
          {/* La barra del titolo accanto alla barra laterale: da qui si trascina la finestra */}
          <div data-titlebar data-tauri-drag-region className={titleBar} />
          {content}
        </div>
      )}
      <UndoNotice text={trash.notice} onUndo={trash.undo} />
      <Dialog open={copyOpen && page === "scrivania"}>
        <CopySheet scanner={scanner} copy={copy} run={run} state={state} onClose={closeCopy} onAnother={anotherCopy} />
      </Dialog>
      {/* Fuori dalla griglia: sopra tutto, anche la pillola */}
      <div className={css({ position: "fixed", zIndex: 20 })}>
        <Dialog open={adding}>
          <AddPrinter
            known={props.printers.all}
            active={props.printer}
            locked={locked}
            onAdd={(p, use, status) => {
              (use ? props.printers.use : props.printers.add)(p, status);
              closeAdd();
            }}
            onClose={closeAdd}
          />
        </Dialog>
      </div>
    </div>
  );
}
