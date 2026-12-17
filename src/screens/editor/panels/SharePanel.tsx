// La scheda Condividi del pannello dell'editor: il documento aperto va al
// pannello di condivisione del Mac (share_document), che si apre sopra il
// pulsante: AirDrop, Mail, Messaggi e le altre app. Si manda il file di
// partenza se il documento è un solo file senza ritagli nel formato scelto,
// altrimenti tutte le pagine JPEG. Aperto il pannello non c'è nessun
// messaggio: lo mostra il Mac.
import { useRef, useState } from "react";
import { Share } from "lucide-react";
import { css } from "../../../../styled-system/css";
import { anchorOf, asCommandError, MAX_SAVED_PAGES, shareDocument, type SaveFormat, type ShareAnchor } from "../../../api";
import { Segmented } from "../../../components/Segmented";
import { CROP_DPI, type PageDocument } from "../../../lib/pages";
import { withCause } from "../../../lib/scan";
import { saveName } from "../../../lib/useArchive";
import type { EditorDraft } from "../../../lib/usePrintDraft";
import { Spinner } from "../../../ui";
import { tabId, tabPanelId } from "./PrintPanel";
import { body, note, outParts, resultRaw, ResultLine, saveButton } from "./SavePanel";

const SHARE_LINE = "Si apre il pannello di condivisione del Mac: AirDrop, Mail, Messaggi e le altre app.";
const TOO_MANY = `Si condividono al massimo ${MAX_SAVED_PAGES} pagine alla volta.`;

const shareFailure = (e: unknown) => withCause("Non ho condiviso", asCommandError(e).message);

/** La condivisione del documento aperto, con le scelte della scheda Condividi */
export interface DocShare {
  format: SaveFormat;
  setFormat: (format: SaveFormat) => void;
  /** Si sta preparando la condivisione: il pulsante non riparte */
  sharing: boolean;
  /** L'errore dell'ultima condivisione, finché il documento è quello */
  error: string | null;
  /** Non ora: il documento non è ancora pronto */
  disabled: boolean;
  /** Condivide, con il pannello del Mac sopra il pulsante */
  onShare: (button: HTMLElement) => void;
}

/**
 * La condivisione del documento aperto. Le scelte e l'errore valgono per il
 * documento da cui sono partiti: un altro documento riparte da PDF.
 */
export function useDocShare(draft: EditorDraft): DocShare {
  const key = draft.docKey;
  const [choice, setChoice] = useState<{ doc: PageDocument | null; format: SaveFormat } | null>(null);
  const [sharing, setSharing] = useState<PageDocument | null>(null);
  const [error, setError] = useState<{ doc: PageDocument | null; text: string } | null>(null);
  // Un clic solo: il secondo, prima che React ridisegni il pulsante, non riparte
  const busy = useRef(false);

  const format = choice && choice.doc === key ? choice.format : "pdf";
  const { files, name: docName } = draft;

  const share = async (anchor: ShareAnchor) => {
    let parts: Blob[] | null;
    try {
      parts = await outParts(draft, format);
    } catch (e) {
      return setError({ doc: key, text: shareFailure(e) });
    }
    if (!parts) return setError({ doc: key, text: TOO_MANY });
    try {
      await shareDocument({ name: saveName(files, docName), format, dpi: CROP_DPI, parts }, anchor);
    } catch (e) {
      setError({ doc: key, text: shareFailure(e) });
    }
  };

  const onShare = (button: HTMLElement) => {
    if (busy.current || !draft.doc) return;
    busy.current = true;
    // Il rettangolo al clic, prima che la riga "Preparo la condivisione…" cambi il pannello
    const anchor = anchorOf(button);
    setSharing(key);
    setError(null);
    void share(anchor).finally(() => {
      busy.current = false;
      setSharing(null);
    });
  };

  return {
    format,
    setFormat: (f) => setChoice({ doc: key, format: f }),
    sharing: sharing !== null && sharing === key,
    error: error && error.doc === key ? error.text : null,
    disabled: !draft.doc || draft.counting,
    onShare,
  };
}

/** Il contenuto della scheda Condividi: il formato, cosa succede, il pulsante e l'eventuale errore */
export function SharePanel({ share }: { share: DocShare }) {
  const { format, setFormat, sharing, error, disabled, onShare } = share;
  return (
    <div role="tabpanel" id={tabPanelId("Condividi")} aria-labelledby={tabId("Condividi")} className={body}>
      <div className={css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "18px", p: "20px" })}>
        <Segmented<SaveFormat>
          label="Formato"
          value={format}
          disabled={sharing}
          options={[
            { value: "pdf", label: "PDF" },
            { value: "jpeg", label: "JPEG" },
          ]}
          onChange={setFormat}
        />
        <p className={note}>{SHARE_LINE}</p>
      </div>

      <div className={css({ display: "flex", flexDirection: "column", gap: "12px", p: "20px", borderTop: "1px solid {colors.divider}" })}>
        {/* role status o alert, non aria-live: l'ultimo [aria-live] del pannello è il riepilogo dei fogli */}
        {sharing ? (
          <p role="status" className={css(resultRaw, { display: "flex", alignItems: "center", gap: "8px" })}>
            <Spinner size={13} /> Preparo la condivisione…
          </p>
        ) : (
          error && <ResultLine result={{ text: error, error: true }} />
        )}
        <button
          type="button"
          className={saveButton}
          onClick={(e) => onShare(e.currentTarget)}
          disabled={disabled || sharing}
          aria-busy={sharing}
        >
          <Share size={18} strokeWidth={2} aria-hidden="true" />
          Condividi
        </button>
      </div>
    </div>
  );
}
