// Quale documento salvato mettere sul foglio (componi/aggiungi-documento.html).
import { useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";
import { css, cx } from "../../../styled-system/css";
import type { ArchiveEntry } from "../../api";
import { DialogBox } from "../../components/Reveal";
import { documentTitle, visibleDocuments, whenLine } from "../../lib/documents";
import type { ArchiveState } from "../../lib/useArchive";
import { useDialogKeys } from "../../lib/useDialogKeys";
import { documentPreviews, useCachedPreview } from "../../lib/usePreview";
import { plural } from "../../lib/words";
import { searchField, searchInput, Spinner } from "../../ui";
import { dialogBox, dialogFoot, dialogHead, dialogPrimary, dialogSecondary, dialogText, dialogTitle } from "./dialog";

export function PickDocument({ archive, onCancel, onPlace }: { archive: ArchiveState; onCancel: () => void; onPlace: (entry: ArchiveEntry) => void }) {
  const { entries, message, refresh } = archive;
  // I file cancellati dal Finder non si offrono
  useEffect(() => void refresh(), [refresh]);
  const box = useRef<HTMLDivElement>(null);
  useDialogKeys(box, onCancel);
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  // Un foglio composto non si mette dentro un altro
  const saved = entries?.filter((e) => e.kind !== "composition");
  const shown = visibleDocuments(saved ?? [], { filter: "tutti", query });
  const chosen = shown.find((e) => e.id === picked) ?? shown[0];

  return (
    <DialogBox ref={box} aria-labelledby={titleId} className={cx(dialogBox, css({ minH: "412px" }))}>
      <div className={dialogHead}>
        <h2 id={titleId} className={dialogTitle}>
          Quale documento?
        </h2>
        <span className={dialogText}>Le stampe e le scansioni che hai salvato</span>
      </div>
      <div className={css({ flexShrink: 0, px: "24px", pt: "4px", pb: "12px" })}>
        <label className={searchField} style={{ width: "100%", height: 36, paddingInline: 12 }}>
          <Search size={15} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && chosen && onPlace(chosen)}
            placeholder="Cerca per nome"
            aria-label="Cerca per nome"
            spellCheck={false}
            autoComplete="off"
            className={searchInput}
          />
        </label>
      </div>
      <div role="group" aria-label="Documenti" className={grid}>
        {shown.map((e) => (
          <Card key={e.id} entry={e} chosen={e === chosen} onChoose={() => setPicked(e.id)} onPlace={() => onPlace(e)} />
        ))}
        {shown.length === 0 && (
          <p role="status" className={empty}>
            {!saved ? <Spinner size={18} /> : saved.length === 0 ? message ?? "Non hai ancora salvato niente." : `Nessun documento con «${query.trim()}» nel nome.`}
          </p>
        )}
      </div>
      <div className={dialogFoot}>
        <button type="button" className={dialogSecondary} onClick={onCancel}>
          Annulla
        </button>
        <button type="button" className={dialogPrimary} disabled={!chosen} onClick={() => chosen && onPlace(chosen)}>
          Metti sul foglio
        </button>
      </div>
    </DialogBox>
  );
}

function Card({ entry, chosen, onChoose, onPlace }: { entry: ArchiveEntry; chosen: boolean; onChoose: () => void; onPlace: () => void }) {
  const preview = useCachedPreview(documentPreviews, entry.id);
  const title = documentTitle(entry);
  return (
    <button
      type="button"
      aria-pressed={chosen}
      title={`${title}. ${whenLine(entry, Date.now())}`}
      // Esplicito: senza, WebKit su Mac salta i pulsanti con Tab
      tabIndex={0}
      className={card}
      onClick={onChoose}
      onDoubleClick={onPlace}
    >
      <span className={css({ h: "108px", display: "flex", alignItems: "flex-end", justifyContent: "center" })}>
        {preview ? <img src={preview} alt="" className={image} /> : <span className={blank} />}
      </span>
      <b className={css({ display: "block", mt: "10px", fontSize: "13.5px", fontWeight: 700, lineClamp: 2, overflowWrap: "anywhere" })}>{title}</b>
      <span className={css({ fontSize: "12.5px", color: "muted", fontVariantNumeric: "tabular-nums" })}>{plural(entry.pages, "pagina", "pagine")}</span>
    </button>
  );
}

const grid = css({
  // Alta almeno una riga anche senza risultati: cercando la finestra non salta
  flex: 1,
  minH: "203px",
  overflowY: "auto",
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  alignContent: "start",
  gap: "10px",
  px: "24px",
  pt: "2px",
  pb: "24px",
});
const card = css({
  minW: 0,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  px: "8px",
  pt: "12px",
  pb: "10px",
  border: 0,
  borderRadius: "10px",
  bg: "transparent",
  color: "text",
  textAlign: "center",
  fontSize: "15px",
  lineHeight: 1.4,
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover": { bg: "ctl.rowHover" },
  "&[aria-pressed=true]": { bg: "ctl.rowOn", boxShadow: "0 0 0 2px {colors.focusRing}" },
});
const image = css({ display: "block", maxW: "112px", maxH: "106px", bg: "paper", borderRadius: "sheet", boxShadow: "deskSheet" });
const blank = css({ w: "78px", h: "106px", bg: "paper", borderRadius: "sheet", boxShadow: "deskSheet" });
const empty = css({ gridColumn: "1 / -1", alignSelf: "center", m: 0, py: "70px", textAlign: "center", fontSize: "14px", color: "muted" });
