// La scheda Salva del pannello dell'editor: il documento aperto, tutte le sue
// pagine nell'ordine della colonna, diventa un documento nuovo in Documenti,
// in PDF o in JPEG. Una scansione di Documenti con una pagina ritagliata può
// anche sostituire l'originale. Con "In una cartella" il documento va dove
// l'utente sceglie nella finestra Salva del Mac (export_document), fuori da
// Documenti. Il documento aperto non cambia.
import { useRef, useState, type ReactNode } from "react";
import { Download, FolderOpen } from "lucide-react";
import { css } from "../../../../styled-system/css";
import {
  asCommandError,
  exportDocument,
  MAX_SAVED_PAGES,
  type ArchiveEntry,
  type DocumentKind,
  type Exported,
  type OutDocument,
  type SaveFormat,
} from "../../../api";
import { Segmented, type SegmentOption } from "../../../components/Segmented";
import { formatRange } from "../../../lib/pageRange";
import { CROP_DPI, shownTurns, type PageDocument, type PageSize } from "../../../lib/pages";
import { withCause } from "../../../lib/scan";
import { croppedName, saveFailure, saveName } from "../../../lib/useArchive";
import type { EditorDraft } from "../../../lib/usePrintDraft";
import { buttonPrimaryRaw, Spinner } from "../../../ui";
import { Row } from "./MoreOptions";
import { tabId, tabPanelId } from "./PrintPanel";

/** Salva pagine JPEG come documento nuovo in Documenti: la voce salvata o il testo dell'errore */
export type SavePages = (name: string, dpi: number, pages: readonly Blob[], format?: SaveFormat) => Promise<ArchiveEntry | string>;
/** Sostituisce le pagine di una scansione di Documenti: la voce aggiornata o il testo dell'errore */
export type ReplacePages = (id: string, dpi: number, pages: readonly Blob[]) => Promise<ArchiveEntry | string>;

/** Il documento di Documenti aperto nell'editor (Apri, Modifica, una scansione appena salvata) */
export interface DocSource {
  id: string;
  kind: DocumentKind;
  format: SaveFormat;
}

/**
 * Un salvataggio della scheda Salva è riuscito (in Documenti, sostituendo
 * l'originale o in una cartella): i ritagli del documento salvato, quelli del
 * momento del clic. Da lì in poi quei ritagli non vanno persi.
 */
export type OnSaved = (crops: EditorDraft["crops"]) => void;

/** Dove va il documento salvato */
export type SaveWhere = "documents" | "folder";

const ALL_PAGES = "Si salvano tutte le pagine, nell'ordine della colonna.";
const NO_UNDO = "L'originale in Documenti diventa questo documento. Non si torna indietro.";

/** Cosa si fa con le pagine, per i messaggi: in una cartella o al pannello di condivisione */
export type OutVerb = "salvare" | "condividere";
const PLURAL: Record<OutVerb, string> = { salvare: "salvano", condividere: "condividono" };
const tooMany = (verb: OutVerb) => `Si ${PLURAL[verb]} al massimo ${MAX_SAVED_PAGES} pagine alla volta.`;

/** I formati di Salva e di Condividi */
export const FORMATS: SegmentOption<SaveFormat>[] = [
  { value: "pdf", label: "PDF" },
  { value: "jpeg", label: "JPEG" },
];

/** "La pagina 1 è ritagliata", "Le pagine 1, 3 sono ritagliate" */
const croppedText = (pages: readonly number[]) =>
  pages.length === 1 ? `La pagina ${pages[0]} è ritagliata` : `Le pagine ${formatRange(pages, 0)} sono ritagliate`;

/** I primi byte del file dicono che è proprio di quel formato */
async function startsAs(file: Blob, format: SaveFormat): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  return format === "pdf"
    ? String.fromCharCode(...head) === "%PDF-"
    : head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
}

/** La colonna delle pagine non è più nell'ordine del documento */
const isReordered = ({ list }: EditorDraft) => !!list?.order.some((page, i) => page !== i + 1);

/**
 * Tutte le pagine come JPEG a CROP_DPI, nell'ordine della colonna come le
 * stampa, anche quelle tolte dalla stampa. L'ordine è quello del clic:
 * pageJpegs le dà nell'ordine del documento, ognuna con il suo ritaglio e
 * girata come la mostra l'anteprima sul foglio `sheet`, se l'utente l'ha girata.
 */
async function columnJpegs({ list, turns, pageJpegs }: EditorDraft, sheet: PageSize | null): Promise<Blob[]> {
  const jpegs = await pageJpegs(turns, sheet);
  return list ? list.order.map((page) => jpegs[page - 1]) : jpegs;
}

/**
 * Il file di partenza andrebbe com'è, ma le pagine riordinate o girate vanno
 * rese e sono troppe: perché, e come rimediare. «Tutte» rimette la colonna in
 * ordine (listFromRange) e in stampa anche le pagine tolte. `turned`: le
 * pagine che escono girate, in ordine.
 */
function tooManyChanged(draft: EditorDraft, turned: readonly number[], verb: OutVerb): string {
  const one = turned.length === 1;
  const reordered = isReordered(draft);
  const causes = [
    reordered && "le pagine riordinate",
    turned.length > 0 && (one ? `la pagina ${turned[0]} girata` : `le pagine ${formatRange(turned, 0)} girate`),
  ];
  const fixes = [
    turned.length > 0 && `${one ? "rimettila com'era" : "rimettile com'erano"} con i pulsanti Ruota sopra l'anteprima`,
    reordered &&
      `vai in Stampa e premi Tutte nella riga Pagine: le pagine tornano in ordine${draft.list?.off.size ? ", e in stampa anche quelle escluse" : ""}`,
  ];
  return (
    `Con ${causes.filter(Boolean).join(" e ")} se ne ${PLURAL[verb]} al massimo ${MAX_SAVED_PAGES} alla volta. ` +
    `Per ${verb} il file com'è, ${fixes.filter(Boolean).join(", poi ")}.`
  );
}

/**
 * Le parti da mandare fuori dall'archivio (in una cartella o al pannello di
 * condivisione): il file di partenza così com'è se il documento è un solo
 * file nel formato scelto, senza ritagli né pagine riordinate o che escono
 * girate (una orizzontale raddrizzata torna com'era nel file), altrimenti
 * tutte le pagine JPEG a CROP_DPI, girate e nell'ordine della colonna. Il
 * testo dell'errore se le pagine da rendere sono più di MAX_SAVED_PAGES: il conteggio si guarda prima di rendere, così un documento
 * lungo non prepara JPEG da buttare (il file di partenza va sempre). Va
 * chiamata subito al clic: legge i file e le scelte di quel momento.
 */
export async function outParts(draft: EditorDraft, sheet: PageSize | null, format: SaveFormat, verb: OutVerb): Promise<Blob[] | string> {
  const { files, crops, pages, doc, turns } = draft;
  const original = files.length === 1 && Object.keys(crops).length === 0 && (await startsAs(files[0], format));
  const turned = original && doc ? Object.keys(await shownTurns(doc, turns, sheet)).map(Number) : [];
  if (original && !isReordered(draft) && turned.length === 0) return [files[0]];
  if (pages !== null && pages > MAX_SAVED_PAGES) return original ? tooManyChanged(draft, turned, verb) : tooMany(verb);
  const jpegs = await columnJpegs(draft, sheet);
  return jpegs.length > MAX_SAVED_PAGES ? tooMany(verb) : jpegs;
}

/** Il messaggio dopo il salvataggio in una cartella: il nome del file, o quanti file e in che cartella */
export function exportedText({ files, folder }: Exported): string {
  if (files.length === 1) return `Salvato: ${files[0].slice(files[0].lastIndexOf("/") + 1)}`;
  return `Salvati ${files.length} file in ${folder}`;
}

/** Salva in una cartella scelta dall'utente: il messaggio, null se la finestra si è chiusa senza scegliere */
async function saveToFolder(doc: OutDocument): Promise<{ text: string; error: boolean } | null> {
  try {
    const done = await exportDocument(doc);
    return done && { text: exportedText(done), error: false };
  } catch (e) {
    return { text: withCause("Non ho salvato", asCommandError(e).message), error: true };
  }
}

/** Il salvataggio del documento aperto, con le scelte della scheda Salva */
export interface DocSave {
  /** In Documenti o in una cartella scelta dall'utente */
  where: SaveWhere;
  setWhere: (where: SaveWhere) => void;
  format: SaveFormat;
  setFormat: (format: SaveFormat) => void;
  /** Si può sostituire l'originale: una scansione di Documenti con una pagina ritagliata, salvando in Documenti */
  canReplace: boolean;
  /** "Sostituisci" l'originale scelto (solo con canReplace) */
  replace: boolean;
  setReplace: (replace: boolean) => void;
  /** I numeri delle pagine ritagliate, in ordine */
  croppedPages: readonly number[];
  /** Si sta salvando: il pulsante non riparte */
  saving: boolean;
  /** Com'è andato l'ultimo salvataggio, finché il documento è quello */
  result: { text: string; error: boolean } | null;
  /** Non ora: il documento non è ancora pronto */
  disabled: boolean;
  onSave: () => void;
}

interface Choice {
  doc: PageDocument | null;
  where: SaveWhere;
  format: SaveFormat;
  replace: boolean;
}

/**
 * Il salvataggio del documento aperto: tutte le pagine, nell'ordine della
 * colonna, come JPEG a CROP_DPI (quelle ritagliate o girate già così), in
 * Documenti o in una cartella. In una cartella un solo file senza ritagli, non
 * riordinato, nel formato scelto e senza pagine che escono girate, va così
 * com'è. Le scelte e il risultato valgono per il documento da cui sono partiti: un altro documento riparte da In Documenti,
 * PDF, "Nuovo" e nessun risultato. `sheet` è il foglio dell'anteprima.
 */
export function useDocSave(
  draft: EditorDraft,
  sheet: PageSize | null,
  source: DocSource | undefined,
  onSavePages: SavePages,
  onReplacePages: ReplacePages,
  onSaved?: OnSaved,
): DocSave {
  const key = draft.docKey;
  const [choice, setChoice] = useState<Choice | null>(null);
  const [saving, setSaving] = useState<PageDocument | null>(null);
  const [result, setResult] = useState<{ doc: PageDocument | null; text: string; error: boolean } | null>(null);
  // Un clic solo: il secondo, prima che React ridisegni il pulsante, non riparte
  const busy = useRef(false);

  const mine = choice && choice.doc === key ? choice : null;
  const where = mine?.where ?? "documents";
  const croppedPages = Object.keys(draft.crops)
    .map(Number)
    .sort((a, b) => a - b);
  const cropped = croppedPages.length > 0;
  const canReplace = where === "documents" && !!source && source.kind === "scan" && cropped;
  const replace = canReplace && !!mine?.replace;
  // Sostituendo si tiene il formato dell'originale
  const format = replace && source ? source.format : (mine?.format ?? "pdf");
  const choose = (next: Partial<Omit<Choice, "doc">>) =>
    setChoice({ doc: key, where, format: mine?.format ?? "pdf", replace: mine?.replace ?? false, ...next });

  const { files, name: docName, pages, crops } = draft;
  const finish = (text: string | null, error = false) => setResult(text === null ? null : { doc: key, text, error });

  const toDocuments = async (saved: () => void) => {
    const target = replace && source ? source.id : null;
    // Un documento di Documenti ritagliato (scansione, PDF, foto) diventa
    // "<nome> ritagliato", accanto all'originale con lo stesso nome. Un file
    // dal Mac non ha un originale in Documenti: tiene il suo nome
    const name = cropped && source ? croppedName(files, docName) : saveName(files, docName);
    const entry = await columnJpegs(draft, sheet).then(
      (jpegs) => (target ? onReplacePages(target, CROP_DPI, jpegs) : onSavePages(name, CROP_DPI, jpegs, format)),
      (e: unknown) => saveFailure(e),
    );
    if (typeof entry === "string") return finish(entry, true);
    finish(target ? `Originale sostituito: ${entry.name}` : `Salvato in Documenti: ${entry.name}`);
    saved();
  };

  const toFolder = async (saved: () => void) => {
    let parts: Blob[] | string;
    try {
      parts = await outParts(draft, sheet, format, "salvare");
    } catch (e) {
      return finish(withCause("Non ho salvato", asCommandError(e).message), true);
    }
    if (typeof parts === "string") return finish(parts, true);
    const done = await saveToFolder({ name: saveName(files, docName), format, dpi: CROP_DPI, parts });
    finish(done && done.text, done?.error);
    if (done && !done.error) saved();
  };

  const onSave = () => {
    if (busy.current || !draft.doc) return;
    if (where === "documents" && pages !== null && pages > MAX_SAVED_PAGES) {
      finish(tooMany("salvare"), true);
      return;
    }
    busy.current = true;
    setSaving(key);
    setResult(null);
    // I ritagli di questo clic: quelli fatti mentre si salva non sono salvati
    const saved = () => onSaved?.(crops);
    void (where === "folder" ? toFolder(saved) : toDocuments(saved)).finally(() => {
      busy.current = false;
      setSaving(null);
    });
  };

  return {
    where,
    setWhere: (w) => choose({ where: w }),
    format,
    setFormat: (f) => choose({ format: f }),
    canReplace,
    replace,
    setReplace: (r) => choose({ replace: r }),
    croppedPages,
    saving: saving !== null && saving === key,
    result: result && result.doc === key ? result : null,
    disabled: !draft.doc || draft.counting,
    onSave,
  };
}

/** Il contenuto della scheda Salva (tavola cp/editor-salva.html): le righe, la nota sull'ordine, il pulsante e com'è andata */
export function SavePanel({ save }: { save: DocSave }) {
  const { where, setWhere, format, setFormat, canReplace, replace, setReplace, croppedPages, saving, result, disabled, onSave } = save;
  const folder = where === "folder";
  return (
    <div role="tabpanel" id={tabPanelId("Salva")} aria-labelledby={tabId("Salva")} className={body}>
      <div className={content}>
        <Row label="Dove">
          <Segmented<SaveWhere>
            inline
            hideLabel
            label="Dove"
            value={where}
            disabled={saving}
            options={[
              { value: "documents", label: "In Documenti" },
              { value: "folder", label: "In una cartella" },
            ]}
            onChange={setWhere}
          />
        </Row>
        <Row label="Formato" last={!canReplace}>
          <Segmented<SaveFormat>
            inline
            hideLabel
            label="Formato"
            value={format}
            // Sostituendo, il formato resta quello dell'originale
            disabled={replace}
            options={FORMATS}
            onChange={setFormat}
          />
        </Row>
        {canReplace && (
          <Row label="Con il ritaglio" help={croppedText(croppedPages)} helpId="crop-help" last>
            <Segmented<"new" | "replace">
              inline
              hideLabel
              label="Con il ritaglio"
              describedBy="crop-help"
              value={replace ? "replace" : "new"}
              options={[
                { value: "new", label: "Nuovo" },
                { value: "replace", label: "Sostituisci" },
              ]}
              onChange={(v) => setReplace(v === "replace")}
            />
          </Row>
        )}
        {replace && <p className={css(noteRaw, { color: "error" })}>{NO_UNDO}</p>}
        <p className={note}>{ALL_PAGES}</p>
      </div>

      <div className={footer}>
        {/* role status o alert, non aria-live: l'ultimo [aria-live] del pannello è il riepilogo dei fogli */}
        {saving ? <BusyLine>{folder ? "Salvo il documento…" : "Salvo in Documenti…"}</BusyLine> : result && <ResultLine result={result} />}
        <button type="button" className={mainButton} onClick={onSave} disabled={disabled || saving} aria-busy={saving}>
          {folder ? (
            <FolderOpen size={16} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Download size={16} strokeWidth={2} aria-hidden="true" />
          )}
          {folder ? "Scegli dove salvare" : replace ? "Sostituisci in Documenti" : "Salva in Documenti"}
        </button>
      </div>
    </div>
  );
}

/** Mentre si lavora: role status con la rotella */
export function BusyLine({ children }: { children: ReactNode }) {
  return (
    <p role="status" className={css(resultRaw, { display: "flex", alignItems: "center", gap: "8px" })}>
      <Spinner size={13} /> {children}
    </p>
  );
}

/** Com'è andata: role status, o alert per un errore (non aria-live, vedi sopra) */
export function ResultLine({ result }: { result: { text: string; error: boolean } }) {
  return (
    <p role={result.error ? "alert" : "status"} className={css(resultRaw, result.error && { color: "error" })}>
      {result.text}
    </p>
  );
}

// Gli stili delle due schede, Salva e Condividi: come quelli del pannello
// Stampa (`.insp` delle tavole: testo di 15 px, righe, piede sullo scontrino)
export const body = css({ flex: 1, minH: 0, display: "flex", flexDirection: "column", fontSize: "15px", lineHeight: 1.4 });
export const content = css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", flexDirection: "column", pt: "12px", px: "18px" });
export const footer = css({
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  pt: "14px",
  px: "18px",
  pb: "16px",
  borderTop: "1px solid {colors.divider}",
  bg: "editor.receipt",
});

const noteRaw = css.raw({ m: 0, mt: "12px", fontSize: "13px", color: "muted" });
export const note = css(noteRaw);

const resultRaw = css.raw({ m: 0, bg: "zone", borderRadius: "button", px: "12px", py: "8px", fontSize: "13px", color: "text" });

// Alto come il pulsante Stampa: è quello che si cerca con gli occhi
export const mainButton = css(buttonPrimaryRaw, { minH: "46px" });
