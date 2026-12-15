// Archivio: vista "Archivio" della variante Rail di design/Main.dc.html.
// Per ora solo le scansioni: le stampe non si archiviano.
import { useEffect, useRef, useState } from "react";
import { Check, CircleAlert, ExternalLink, FolderOpen, Info, ScanLine, Trash2 } from "lucide-react";
import { css } from "../../styled-system/css";
import type { ArchiveEntry } from "../api";
import type { Nav } from "../components/PrinterZone";
import { SectionLayout } from "../components/SectionZone";
import { entryMeta, fileLabel, formatWhen, type ScanPhase } from "../lib/scan";
import type { SavedPrinter } from "../lib/storage";
import { openEntry, revealEntry, type ArchiveState } from "../lib/useArchive";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { buttonPrimary, h2Raw, Spinner } from "../ui";

interface Props {
  printer: SavedPrinter;
  printerState: PrinterStatusState;
  /** Una scansione in corso si vede nella zona della stampante */
  phase: ScanPhase | null;
  archive: ArchiveState;
  nav: Nav;
  /** Assente durante una stampa o una scansione: la stampante non si cambia a metà */
  onSearch?: () => void;
}

export function ArchiveScreen({ printer, printerState, phase, archive, nav, onSearch }: Props) {
  const { entries } = archive;

  // All'apertura si rilegge l'archivio (file cancellati dal Finder);
  // dopo ogni scansione la lista si aggiorna da sola.
  const { refresh } = archive;
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <SectionLayout printer={printer} state={printerState} phase={phase} nav={nav} onChangePrinter={onSearch}>
      <h2 className={css(h2Raw, { fontSize: "34px" })}>Archivio</h2>
      <MessageLine error={archive.message} />

      {/* Ancora da leggere (succede solo nei primi istanti dopo l'avvio):
          niente al posto dell'elenco, che poi compare senza spostare nulla */}
      {entries === null ? null : entries.length === 0 ? (
        <section
          className={css({
            bg: "card",
            borderRadius: "18px",
            p: "28px",
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: "14px",
          })}
        >
          <strong className={css({ fontSize: "17px", fontWeight: "semibold" })}>Ancora nessuna scansione.</strong>
          <span className={css({ fontSize: "14px", color: "muted" })}>
            Quello che scansioni con PrintDesk compare qui, dal più recente.
          </span>
          <button type="button" className={buttonPrimary} onClick={() => nav.go("scansione")}>
            <ScanLine size={16} strokeWidth={2} aria-hidden="true" />
            Vai a Scansione
          </button>
        </section>
      ) : (
        <ul className={css({ m: 0, p: 0, listStyle: "none", bg: "card", borderRadius: "18px", overflow: "hidden" })}>
          {entries.map((e) => (
            <Row key={e.id} entry={e} archive={archive} />
          ))}
        </ul>
      )}
    </SectionLayout>
  );
}

/** Una riga: icona, nome e dettagli, data, Apri, Finder, Elimina.
 *  Elimina chiede conferma con un secondo clic, senza cambiare larghezza. */
function Row({ entry, archive }: { entry: ArchiveEntry; archive: ArchiveState }) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const name = fileLabel(entry);
  const onDelete = async () => {
    if (!confirming) {
      setConfirming(true);
      timer.current = window.setTimeout(() => setConfirming(false), 4000);
      return;
    }
    window.clearTimeout(timer.current);
    setDeleting(true);
    const ok = await archive.remove(entry.id);
    // Se è andata bene la riga sparisce; altrimenti torna com'era
    if (!ok) {
      setDeleting(false);
      setConfirming(false);
    }
  };

  return (
    <li
      className={css({
        display: "grid",
        gridTemplateColumns: "auto 1fr auto auto auto auto",
        gap: "12px",
        alignItems: "center",
        p: "12px 14px 12px 18px",
        // Le tre proprietà separate: "borderTop" prevale su "borderColor" e
        // la riga prenderebbe il colore del testo
        borderTopWidth: "1px",
        borderTopStyle: "solid",
        borderTopColor: "divider",
        _first: { borderTopWidth: 0 },
      })}
    >
      <PageGlyph color={entry.color === "color"} />
      <div className={css({ minW: 0 })}>
        <div data-selectable className={css({ fontSize: "15px", fontWeight: "semibold", truncate: true })} title={name}>
          {name}
        </div>
        <div aria-live="polite" className={css({ fontSize: "13px", truncate: true, color: confirming ? "error" : "muted" })}>
          {confirming ? "Clicca di nuovo il cestino per eliminarla dal Mac." : entryMeta(entry)}
        </div>
      </div>
      <span className={css({ fontSize: "13px", color: "muted", whiteSpace: "nowrap", mr: "4px" })}>
        {formatWhen(entry.createdAt)}
      </span>
      <button type="button" className={iconButton} aria-label={`Apri ${name}`} title="Apri" onClick={() => void openEntry(entry.id).then(archive.report)}
      >
        <ExternalLink size={17} strokeWidth={2} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={iconButton}
        aria-label={`Mostra ${name} nel Finder`}
        title="Mostra nel Finder"
        onClick={() => void revealEntry(entry.id).then(archive.report)}
      >
        <FolderOpen size={17} strokeWidth={2} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={confirming ? iconButtonConfirm : iconButton}
        aria-label={confirming ? `Conferma: elimina ${name}` : `Elimina ${name}`}
        title={confirming ? "Conferma" : "Elimina"}
        disabled={deleting}
        onClick={() => void onDelete()}
      >
        {deleting ? (
          <Spinner size={15} />
        ) : confirming ? (
          <Check size={17} strokeWidth={2.5} aria-hidden="true" />
        ) : (
          <Trash2 size={17} strokeWidth={2} aria-hidden="true" />
        )}
      </button>
    </li>
  );
}

const iconButtonRaw = css.raw({
  w: "touch",
  h: "touch",
  borderRadius: "12px",
  border: 0,
  bg: "zone",
  color: "primary",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  transition: "background .15s, color .15s",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { opacity: 0.6 },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "1px" },
});
const iconButton = css(iconButtonRaw);
// Secondo clic su Elimina: stessa misura, colori dell'errore
const iconButtonConfirm = css(iconButtonRaw, { bg: "errorSoft", color: "error", _hover: { _enabled: { bg: "errorSoft" } } });

/** Il foglietto della riga (.th del design) */
function PageGlyph({ color }: { color: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={css({
        w: "30px",
        h: "38px",
        borderRadius: "4px",
        bg: "paper",
        boxShadow: "paperEdge",
        p: "6px 5px",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: "3px",
        flexShrink: 0,
      })}
    >
      {/* La prima riga è azzurra se la scansione è a colori */}
      <b className={css(glyphBarRaw, { bg: color ? "paper.tint" : "paper.edge" })} />
      <b className={css(glyphBarRaw)} />
      <b className={css(glyphBarRaw, { w: "60%" })} />
    </span>
  );
}

const glyphBarRaw = css.raw({ h: "2px", bg: "paper.edge", borderRadius: "1px" });

/** La riga sotto il titolo: dove stanno le scansioni o, se qualcosa non è
 *  andato, l'errore al suo posto. Alta una riga sempre, così niente si sposta. */
function MessageLine({ error }: { error: string | null }) {
  const Icon = error ? CircleAlert : Info;
  const text = error ?? "Le scansioni restano solo su questo Mac, nella cartella di PrintDesk.";
  return (
    <p
      role="status"
      data-selectable
      title={error ?? undefined}
      className={css({
        m: 0,
        h: "20px",
        display: "flex",
        alignItems: "center",
        gap: "8px",
        fontSize: "13px",
        color: error ? "error" : "muted",
        minW: 0,
      })}
    >
      <Icon size={14} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
      <span className={css({ truncate: true })}>{text}</span>
    </p>
  );
}
