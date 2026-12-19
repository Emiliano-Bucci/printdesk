// La scheda Salva del pannello dell'editor: il documento aperto, tutte le sue
// pagine nell'ordine del documento, diventa un documento nuovo in Documenti,
// in PDF o in JPEG. Una scansione di Documenti con una pagina ritagliata può
// anche sostituire l'originale. Con "In una cartella" il documento va dove
// l'utente sceglie nella finestra Salva del Mac (export_document), fuori da
// Documenti. Il documento aperto non cambia.
import { useRef, useState } from "react";
import { FolderDown, FolderOpen } from "lucide-react";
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
import { Segmented } from "../../../components/Segmented";
import { CROP_DPI, type PageDocument } from "../../../lib/pages";
import { withCause } from "../../../lib/scan";
import { croppedName, saveFailure, saveName } from "../../../lib/useArchive";
import type { EditorDraft } from "../../../lib/usePrintDraft";
import { buttonPrimaryRaw, Spinner } from "../../../ui";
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

const ALL_PAGES = "Si salvano tutte le pagine, nell'ordine del documento.";
const NO_UNDO = "L'originale in Documenti diventa questo documento. Non si torna indietro.";
const TOO_MANY = `Si salvano al massimo ${MAX_SAVED_PAGES} pagine alla volta.`;

/** I primi byte del file dicono che è proprio di quel formato */
async function startsAs(file: Blob, format: SaveFormat): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  return format === "pdf"
    ? String.fromCharCode(...head) === "%PDF-"
    : head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
}

/**
 * Le parti da mandare fuori dall'archivio (in una cartella o al pannello di
 * condivisione): il file di partenza così com'è se il documento è un solo
 * file senza ritagli nel formato scelto, altrimenti tutte le pagine JPEG a
 * CROP_DPI, nell'ordine del documento. null se le pagine da rendere sono più
 * di MAX_SAVED_PAGES: il conteggio si guarda prima di rendere, così un
 * documento lungo non prepara JPEG da buttare (il file di partenza va
 * sempre). Va chiamata subito al clic: legge i file e i ritagli di quel momento.
 */
export async function outParts(draft: EditorDraft, format: SaveFormat): Promise<Blob[] | null> {
  const { files, crops, pages, pageJpegs } = draft;
  if (files.length === 1 && Object.keys(crops).length === 0 && (await startsAs(files[0], format))) return [files[0]];
  if (pages !== null && pages > MAX_SAVED_PAGES) return null;
  const jpegs = await pageJpegs();
  return jpegs.length > MAX_SAVED_PAGES ? null : jpegs;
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
  /** "Sostituisci l'originale" scelto (solo con canReplace) */
  replace: boolean;
  setReplace: (replace: boolean) => void;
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
 * Il salvataggio del documento aperto: tutte le pagine, nell'ordine del
 * documento, come JPEG a CROP_DPI (quelle ritagliate già ritagliate), in
 * Documenti o in una cartella. In una cartella un solo file senza ritagli nel
 * formato scelto va così com'è. Le scelte e il risultato valgono per il
 * documento da cui sono partiti: un altro documento riparte da In Documenti,
 * PDF, "Salva come nuovo" e nessun risultato.
 */
export function useDocSave(
  draft: EditorDraft,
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
  const cropped = Object.keys(draft.crops).length > 0;
  const canReplace = where === "documents" && !!source && source.kind === "scan" && cropped;
  const replace = canReplace && !!mine?.replace;
  // Sostituendo si tiene il formato dell'originale
  const format = replace && source ? source.format : (mine?.format ?? "pdf");
  const choose = (next: Partial<Omit<Choice, "doc">>) =>
    setChoice({ doc: key, where, format: mine?.format ?? "pdf", replace: mine?.replace ?? false, ...next });

  const { files, name: docName, pages, pageJpegs, crops } = draft;
  const finish = (text: string | null, error = false) => setResult(text === null ? null : { doc: key, text, error });

  const toDocuments = async (saved: () => void) => {
    const target = replace && source ? source.id : null;
    // Un documento di Documenti ritagliato (scansione, PDF, foto) diventa
    // "<nome> ritagliato", accanto all'originale con lo stesso nome. Un file
    // dal Mac non ha un originale in Documenti: tiene il suo nome
    const name = cropped && source ? croppedName(files, docName) : saveName(files, docName);
    const entry = await pageJpegs().then(
      (jpegs) => (target ? onReplacePages(target, CROP_DPI, jpegs) : onSavePages(name, CROP_DPI, jpegs, format)),
      (e: unknown) => saveFailure(e),
    );
    if (typeof entry === "string") return finish(entry, true);
    finish(target ? `Originale sostituito: ${entry.name}` : `Salvato in Documenti: ${entry.name}`);
    saved();
  };

  const toFolder = async (saved: () => void) => {
    let parts: Blob[] | null;
    try {
      parts = await outParts(draft, format);
    } catch (e) {
      return finish(withCause("Non ho salvato", asCommandError(e).message), true);
    }
    if (!parts) return finish(TOO_MANY, true);
    const done = await saveToFolder({ name: saveName(files, docName), format, dpi: CROP_DPI, parts });
    finish(done && done.text, done?.error);
    if (done && !done.error) saved();
  };

  const onSave = () => {
    if (busy.current || !draft.doc) return;
    if (where === "documents" && pages !== null && pages > MAX_SAVED_PAGES) {
      finish(TOO_MANY, true);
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
    saving: saving !== null && saving === key,
    result: result && result.doc === key ? result : null,
    disabled: !draft.doc || draft.counting,
    onSave,
  };
}

/** Il contenuto della scheda Salva: dove, formato, cosa fare col ritaglio, il pulsante e com'è andata */
export function SavePanel({ save }: { save: DocSave }) {
  const { where, setWhere, format, setFormat, canReplace, replace, setReplace, saving, result, disabled, onSave } = save;
  const folder = where === "folder";
  return (
    <div role="tabpanel" id={tabPanelId("Salva")} aria-labelledby={tabId("Salva")} className={body}>
      <div className={css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "18px", p: "20px" })}>
        <Segmented<SaveWhere>
          label="Dove"
          value={where}
          disabled={saving}
          options={[
            { value: "documents", label: "In Documenti" },
            { value: "folder", label: "In una cartella" },
          ]}
          onChange={setWhere}
        />
        <Segmented<SaveFormat>
          label="Formato"
          value={format}
          // Sostituendo, il formato resta quello dell'originale
          disabled={replace}
          options={[
            { value: "pdf", label: "PDF" },
            { value: "jpeg", label: "JPEG" },
          ]}
          onChange={setFormat}
        />
        {canReplace && (
          <div className={css({ display: "flex", flexDirection: "column", gap: "8px" })}>
            <Segmented<"new" | "replace">
              label="Con il ritaglio"
              value={replace ? "replace" : "new"}
              options={[
                { value: "new", label: "Salva come nuovo" },
                { value: "replace", label: "Sostituisci l'originale" },
              ]}
              onChange={(v) => setReplace(v === "replace")}
            />
            {replace && <p className={css(noteRaw, { color: "error" })}>{NO_UNDO}</p>}
          </div>
        )}
        <p className={note}>{ALL_PAGES}</p>
      </div>

      <div className={css({ display: "flex", flexDirection: "column", gap: "12px", p: "20px", borderTop: "1px solid {colors.divider}" })}>
        {/* role status o alert, non aria-live: l'ultimo [aria-live] del pannello è il riepilogo dei fogli */}
        {saving ? (
          <p role="status" className={css(resultRaw, { display: "flex", alignItems: "center", gap: "8px" })}>
            <Spinner size={13} /> {folder ? "Salvo il documento…" : "Salvo in Documenti…"}
          </p>
        ) : (
          result && <ResultLine result={result} />
        )}
        <button type="button" className={saveButton} onClick={onSave} disabled={disabled || saving} aria-busy={saving}>
          {folder ? (
            <FolderOpen size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <FolderDown size={18} strokeWidth={2} aria-hidden="true" />
          )}
          {folder ? "Scegli dove salvare" : replace ? "Sostituisci in Documenti" : "Salva in Documenti"}
        </button>
      </div>
    </div>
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

export const body = css({ flex: 1, minH: 0, display: "flex", flexDirection: "column" });

const noteRaw = css.raw({ m: 0, fontSize: "13px", lineHeight: 1.4, color: "muted" });
export const note = css(noteRaw);

export const resultRaw = css.raw({ m: 0, bg: "zone", borderRadius: "12px", px: "14px", py: "10px", fontSize: "13px", lineHeight: 1.4, color: "text" });

// Alto come il pulsante Stampa: è quello che si cerca con gli occhi
export const saveButton = css(buttonPrimaryRaw, { minH: "48px" });
