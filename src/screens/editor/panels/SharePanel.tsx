// La scheda Condividi del pannello dell'editor: il documento aperto va al
// pannello di condivisione del Mac (share_document), che si apre sopra il
// pulsante: AirDrop, Mail, Messaggi e le altre app. Si manda il file di
// partenza se il documento è un solo file nel formato scelto, senza
// ritagli né pagine riordinate o che escono girate, altrimenti tutte le JPEG,
// girate e nell'ordine della colonna. Aperto il pannello non c'è nessun
// messaggio: lo mostra il Mac.
import { useRef, useState } from "react";
import { Share } from "lucide-react";
import { anchorOf, asCommandError, shareDocument, type SaveFormat, type ShareAnchor } from "../../../api";
import { Unfold } from "../../../components/Reveal";
import { Segmented } from "../../../components/Segmented";
import { CROP_DPI, type PageDocument, type PageSize } from "../../../lib/pages";
import { withCause } from "../../../lib/scan";
import { saveName } from "../../../lib/useArchive";
import type { EditorDraft } from "../../../lib/usePrintDraft";
import { panelBody, panelContent, panelFooter, Row } from "./MoreOptions";
import { tabId, tabPanelId } from "./PrintPanel";
import { BusyLine, FORMATS, mainButton, note, outParts, ResultLine } from "./SavePanel";

const SHARE_LINE = "Si apre il pannello di condivisione del Mac: AirDrop, Mail, Messaggi e le altre app.";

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
 * `sheet` è il foglio dell'anteprima.
 */
export function useDocShare(draft: EditorDraft, sheet: PageSize | null): DocShare {
  const key = draft.docKey;
  const [choice, setChoice] = useState<{ doc: PageDocument | null; format: SaveFormat } | null>(null);
  const [sharing, setSharing] = useState<PageDocument | null>(null);
  const [error, setError] = useState<{ doc: PageDocument | null; text: string } | null>(null);
  // Un clic solo: il secondo, prima che React ridisegni il pulsante, non riparte
  const busy = useRef(false);

  const format = choice && choice.doc === key ? choice.format : "pdf";
  const { files, name: docName } = draft;

  const share = async (anchor: ShareAnchor) => {
    let parts: Blob[] | string;
    try {
      parts = await outParts(draft, sheet, format, "condividere");
    } catch (e) {
      return setError({ doc: key, text: shareFailure(e) });
    }
    if (typeof parts === "string") return setError({ doc: key, text: parts });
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

/** Il contenuto della scheda Condividi (tavola cp/editor-condividi.html): il formato, cosa succede, il pulsante e l'eventuale errore */
export function SharePanel({ share }: { share: DocShare }) {
  const { format, setFormat, sharing, error, disabled, onShare } = share;
  return (
    <div role="tabpanel" id={tabPanelId("Condividi")} aria-labelledby={tabId("Condividi")} className={panelBody}>
      <div className={panelContent}>
        <Row label="Formato" last>
          <Segmented<SaveFormat> inline hideLabel label="Formato" value={format} disabled={sharing} options={FORMATS} onChange={setFormat} />
        </Row>
        <p className={note}>{SHARE_LINE}</p>
      </div>

      <div className={panelFooter}>
        {/* role status o alert, non aria-live: l'ultimo [aria-live] del pannello è il riepilogo dei fogli */}
        <Unfold open={sharing || !!error}>
          {sharing ? <BusyLine>Preparo la condivisione…</BusyLine> : error && <ResultLine result={{ text: error, error: true }} />}
        </Unfold>
        <button
          type="button"
          className={mainButton}
          onClick={(e) => onShare(e.currentTarget)}
          disabled={disabled || sharing}
          aria-busy={sharing}
        >
          <Share size={16} strokeWidth={2} aria-hidden="true" />
          Condividi
        </button>
      </div>
    </div>
  );
}
