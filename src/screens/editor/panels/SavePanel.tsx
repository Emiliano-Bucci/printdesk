// La scheda Salva del pannello dell'editor: il documento aperto, tutte le sue
// pagine nell'ordine del documento, diventa un documento nuovo in Documenti,
// in PDF o in JPEG. Una scansione di Documenti con una pagina ritagliata può
// anche sostituire l'originale. Il documento aperto non cambia.
import { useRef, useState } from "react";
import { FolderDown } from "lucide-react";
import { css } from "../../../../styled-system/css";
import { MAX_SAVED_PAGES, type ArchiveEntry, type DocumentKind, type SaveFormat } from "../../../api";
import { Segmented } from "../../../components/Segmented";
import { CROP_DPI, type PageDocument } from "../../../lib/pages";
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

const ALL_PAGES = "Si salvano tutte le pagine, nell'ordine del documento.";
const NO_UNDO = "L'originale in Documenti diventa questo documento. Non si torna indietro.";
const TOO_MANY = `Si salvano al massimo ${MAX_SAVED_PAGES} pagine alla volta.`;

/** Il salvataggio del documento aperto, con le scelte della scheda Salva */
export interface DocSave {
  format: SaveFormat;
  setFormat: (format: SaveFormat) => void;
  /** Si può sostituire l'originale: una scansione di Documenti con una pagina ritagliata */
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

/**
 * Il salvataggio in Documenti del documento aperto: tutte le pagine, nell'ordine
 * del documento, come JPEG a CROP_DPI (quelle ritagliate già ritagliate). Le
 * scelte e il risultato valgono per il documento da cui sono partiti: un altro
 * documento riparte da PDF, "Salva come nuovo" e nessun risultato.
 */
export function useDocSave(
  draft: EditorDraft,
  source: DocSource | undefined,
  onSavePages: SavePages,
  onReplacePages: ReplacePages,
): DocSave {
  const key = draft.docKey;
  const [choice, setChoice] = useState<{ doc: PageDocument | null; format: SaveFormat; replace: boolean } | null>(null);
  const [saving, setSaving] = useState<PageDocument | null>(null);
  const [result, setResult] = useState<{ doc: PageDocument | null; text: string; error: boolean } | null>(null);
  // Un clic solo: il secondo, prima che React ridisegni il pulsante, non riparte
  const busy = useRef(false);

  const mine = choice && choice.doc === key ? choice : null;
  const cropped = Object.keys(draft.crops).length > 0;
  const canReplace = !!source && source.kind === "scan" && cropped;
  const replace = canReplace && !!mine?.replace;
  // Sostituendo si tiene il formato dell'originale
  const format = replace && source ? source.format : (mine?.format ?? "pdf");
  const choose = (next: { format?: SaveFormat; replace?: boolean }) =>
    setChoice({ doc: key, format: mine?.format ?? "pdf", replace: mine?.replace ?? false, ...next });

  const { files, name: docName, pages, pageJpegs } = draft;
  const onSave = () => {
    if (busy.current || !draft.doc) return;
    if (pages !== null && pages > MAX_SAVED_PAGES) {
      setResult({ doc: key, text: TOO_MANY, error: true });
      return;
    }
    busy.current = true;
    setSaving(key);
    setResult(null);
    const target = replace && source ? source.id : null;
    // Con una pagina ritagliata il documento nuovo è "<nome> ritagliato"
    const name = cropped ? croppedName(files, docName) : saveName(files, docName);
    void pageJpegs()
      .then(
        (jpegs) => (target ? onReplacePages(target, CROP_DPI, jpegs) : onSavePages(name, CROP_DPI, jpegs, format)),
        (e: unknown) => saveFailure(e),
      )
      .then((saved) => {
        setResult(
          typeof saved === "string"
            ? { doc: key, text: saved, error: true }
            : { doc: key, text: target ? `Originale sostituito: ${saved.name}` : `Salvato in Documenti: ${saved.name}`, error: false },
        );
      })
      .finally(() => {
        busy.current = false;
        setSaving(null);
      });
  };

  return {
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

/** Il contenuto della scheda Salva: formato, cosa fare col ritaglio, il pulsante e com'è andata */
export function SavePanel({ save }: { save: DocSave }) {
  const { format, setFormat, canReplace, replace, setReplace, saving, result, disabled, onSave } = save;
  return (
    <div role="tabpanel" id={tabPanelId("Salva")} aria-labelledby={tabId("Salva")} className={body}>
      <div className={css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "18px", p: "20px" })}>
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
            <Spinner size={13} /> Salvo in Documenti…
          </p>
        ) : (
          result && (
            <p role={result.error ? "alert" : "status"} className={css(resultRaw, result.error && { color: "error" })}>
              {result.text}
            </p>
          )
        )}
        <button type="button" className={saveButton} onClick={onSave} disabled={disabled || saving} aria-busy={saving}>
          <FolderDown size={18} strokeWidth={2} aria-hidden="true" />
          {replace ? "Sostituisci in Documenti" : "Salva in Documenti"}
        </button>
      </div>
    </div>
  );
}

const body = css({ flex: 1, minH: 0, display: "flex", flexDirection: "column" });

const noteRaw = css.raw({ m: 0, fontSize: "13px", lineHeight: 1.4, color: "muted" });
const note = css(noteRaw);

const resultRaw = css.raw({ m: 0, bg: "zone", borderRadius: "12px", px: "14px", py: "10px", fontSize: "13px", lineHeight: 1.4, color: "text" });

// Alto come il pulsante Stampa: è quello che si cerca con gli occhi
const saveButton = css(buttonPrimaryRaw, { minH: "48px" });
