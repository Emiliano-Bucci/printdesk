// Documenti (tavole cp/documenti*.html, catalogo docs/design/catalogo/documenti.md):
// scansioni e stampe dell'archivio in miniatura, un gruppo per giorno, con la
// ricerca per nome e i filtri Tutti, Scansioni, Stampe. Scelto un documento,
// il pannello a destra lo mostra con i suoi dati e i comandi: per una
// scansione Apri e Stampa (nell'editor), per una stampa Ristampa così e Cambia
// e stampa; per tutti e due Condividi, Mostra nel Finder ed Elimina, che
// chiede prima di spostarlo nel Cestino e lascia 6 secondi per Annulla. In
// fondo all'elenco lo spazio delle copie delle stampe e «Tienile per».
import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, CircleAlert, FolderOpen, Layers, Printer, ScanLine, Search, Share, SlidersHorizontal, Trash } from "lucide-react";
import { MessageLine } from "../components/MessageLine";
import { Popover, Unfold } from "../components/Reveal";
import { css, cx } from "../../styled-system/css";
import { anchorOf, archiveUsage, printSettings, type ArchiveEntry, type ArchiveUsage } from "../api";
import {
  cardLine,
  copiesOf,
  documentTitle,
  FILTERS,
  filterCounts,
  groupByDay,
  isNameTaken,
  isPrint,
  isValidDocumentName,
  printSettingsRows,
  scanRows,
  usageSize,
  visibleDocuments,
  whenLine,
  type DocumentFilter,
} from "../lib/documents";
import { parsePrintRecord } from "../lib/printRecord";
import { revealEntry, shareEntry, TRASH_DELAY_MS, type ArchiveState } from "../lib/useArchive";
import { useReprint, type OnReprint } from "../lib/useReprint";
import { createPreviewCache, useCachedPreview } from "../lib/usePreview";
import { Spinner, titleRaw } from "../ui";

/**
 * Apre nell'editor il documento `id` (read_document). `openedBy`: il
 * data-opener del pulsante, dove torna il focus chiudendo l'editor. Se i file
 * non si leggono, il motivo va nella riga dei messaggi e la pagina resta com'è.
 */
export type OnOpenDocument = (id: string, openedBy: string) => Promise<void>;

interface Props {
  archive: ArchiveState;
  /** Scansiona un foglio, quando non c'è ancora niente */
  onScan: () => void;
  /** Stampa un file, quando non c'è ancora niente */
  onPrint: () => void;
  onReprint: OnReprint;
  /** Apri e Stampa di una scansione: la portano nell'editor */
  onOpen: OnOpenDocument;
  /** Perché ora non si ristampa né si apre un documento: una stampa in corso */
  reprintOff?: string;
}

/** I data-opener di Apri e Stampa, che portano la scansione nell'editor */
const OPEN_BUTTON = "apri-documento";
const PRINT_BUTTON = "stampa-documento";

/**
 * Le miniature delle schede e del pannello: una richiesta per documento, poche
 * alla volta, riusate tra filtri, ricerca, pannello e visite alla pagina.
 */
const thumbs = createPreviewCache();

/** Il documento appena spostato verso il Cestino: l'avviso con Annulla */
interface Trashed {
  id: string;
  name: string;
}

export function DocumentsScreen({ archive, onScan, onPrint, onReprint, onOpen, reprintOff }: Props) {
  const { entries, refresh } = archive;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DocumentFilter>("tutti");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trashed, setTrashed] = useState<Trashed | null>(null);
  // Il documento per cui si chiede del Cestino. La domanda sta qui e non nel suo
  // pannello, che sparisce con il sì: lei finisce di uscire. Solo l'id: il nome
  // può cambiare con la domanda aperta (Rinomina)
  const [askingId, setAskingId] = useState<string | null>(null);
  const askedFrom = useRef<HTMLButtonElement>(null);

  // All'apertura si rilegge l'archivio (file cancellati dal Finder);
  // dopo ogni scansione la lista si aggiorna da sola.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // L'avviso resta quanto Annulla: poi il documento è nel Cestino del Mac
  useEffect(() => {
    if (!trashed) return;
    const timer = window.setTimeout(() => setTrashed(null), TRASH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [trashed]);

  // L'ora di adesso per i gruppi: si rilegge quando cambia l'elenco
  const now = useMemo(() => Date.now(), [entries]);
  const counts = useMemo(() => filterCounts(entries ?? []), [entries]);
  const groups = useMemo(() => groupByDay(visibleDocuments(entries ?? [], { filter, query }), now), [entries, filter, query, now]);
  // Un documento eliminato (anche dal Finder) non resta scelto
  const selected = entries?.find((e) => e.id === selectedId) ?? null;
  // Scelto un altro documento, o sparito il suo, la domanda si chiude e non torna con lui
  if (askingId !== null && askingId !== selected?.id) setAskingId(null);

  const ask = (entry: ArchiveEntry, button: HTMLButtonElement) => {
    askedFrom.current = button;
    setAskingId(entry.id);
  };
  const moveToTrash = (entry: ArchiveEntry) => {
    archive.trash(entry.id);
    thumbs.drop(entry.id);
    setSelectedId(null);
    setTrashed({ id: entry.id, name: documentTitle(entry) });
  };
  const undo = () => {
    if (!trashed) return;
    archive.undoTrash(trashed.id);
    setTrashed(null);
  };
  // Con la stessa chiave nei due `main`: eliminato l'ultimo documento, sono ancora loro
  const overlays = (
    <Fragment key="sopra">
      <TrashQuestion
        entry={askingId !== null && askingId === selected?.id ? selected : null}
        onCancel={() => {
          setAskingId(null);
          askedFrom.current?.focus();
        }}
        onConfirm={moveToTrash}
      />
      <TrashNotice trashed={trashed} onUndo={undo} />
    </Fragment>
  );

  // Ancora da leggere (succede solo nei primi istanti dopo l'avvio): solo il titolo
  if (entries === null || entries.length === 0) {
    return (
      <main className={page}>
        <section className={emptyBody}>
          <h2 className={pageTitle}>Documenti</h2>
          {entries !== null && <FirstUse onScan={onScan} onPrint={onPrint} />}
          {/* Solo un errore: la riga di dove stanno le scansioni la dice già lo stato vuoto */}
          <Unfold open={!!archive.message} gap={22}>
            <MessageLine error={archive.message} />
          </Unfold>
        </section>
        {overlays}
      </main>
    );
  }

  const q = query.trim();
  const empty =
    groups.length > 0 ? null : q === "" ? (
      <p className={css({ m: 0, color: "muted" })}>{filter === "stampe" ? "Ancora nessuna stampa." : "Ancora nessuna scansione."}</p>
    ) : (
      <NoResults query={q} onAll={filter === "tutti" ? undefined : () => setFilter("tutti")} />
    );

  return (
    <main className={page}>
      <section className={body} aria-label="Elenco dei documenti">
        <div className={css({ display: "flex", flexDirection: "column", gap: "14px", flexShrink: 0 })}>
          <div className={css({ display: "flex", alignItems: "center", gap: "14px" })}>
            <h2 className={cx(pageTitle, css({ mr: "auto" }))}>Documenti</h2>
            <label className={searchField}>
              <Search size={15} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cerca per nome"
                aria-label="Cerca per nome"
                spellCheck={false}
                autoComplete="off"
                className={searchInput}
              />
            </label>
          </div>
          <div>
            <div role="group" aria-label="Filtri" className={seg}>
              {FILTERS.map(({ id, label }) => (
                <button key={id} type="button" aria-pressed={filter === id} className={segOption} onClick={() => setFilter(id)}>
                  {label}
                  <span className={segCount}>{counts[id]}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {empty && <div className={css({ flex: 1, display: "grid", placeItems: "center", textAlign: "center" })}>{empty}</div>}
        {/* Scorre solo questa parte: titolo, ricerca e filtri restano in vista.
            Il bordo attorno lascia spazio alle schede, più larghe della colonna, e al loro anello */}
        {groups.length > 0 && (
          <div className={groupsScroll}>
            {groups.map((g) => (
              <section key={g.id} aria-labelledby={`giorno-${g.id}`} className={css({ display: "flex", flexDirection: "column", gap: "4px" })}>
                <h3 id={`giorno-${g.id}`} className={groupTitle}>
                  {g.label}
                </h3>
                <ul className={grid}>
                  {g.entries.map((e) => (
                    <li key={e.id}>
                      <DocCard entry={e} selected={e.id === selectedId} onSelect={() => setSelectedId(e.id)} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        <Unfold open={!!archive.message} gap={18}>
          <MessageLine error={archive.message} />
        </Unfold>
        <SpaceRow archive={archive} />
      </section>

      {selected ? (
        isPrint(selected) ? (
          <PrintDetails key={selected.id} entry={selected} archive={archive} now={now} onReprint={onReprint} reprintOff={reprintOff} onTrash={ask} />
        ) : (
          <ScanDetails key={selected.id} entry={selected} archive={archive} now={now} onOpen={onOpen} openOff={reprintOff} onTrash={ask} />
        )
      ) : (
        <Invite />
      )}
      {overlays}
    </main>
  );
}

/** Le voci di «Tienile per»: il valore vuoto è «Sempre» */
const KEEP_CHOICES: { value: string; label: string }[] = [
  { value: "30", label: "30 giorni" },
  { value: "90", label: "90 giorni" },
  { value: "", label: "Sempre" },
];

/**
 * In fondo all'elenco: quanto occupano le copie delle stampe (archive_usage,
 * riletto a ogni cambio dell'elenco) e la scelta «Tienile per». Se lo spazio
 * non si legge il testo non c'è, e la scelta resta.
 */
function SpaceRow({ archive }: { archive: ArchiveState }) {
  const { entries, keepPrints, setKeepPrints, pruning } = archive;
  const [usage, setUsage] = useState<ArchiveUsage | null>(null);
  const selectId = useId();

  useEffect(() => {
    if (entries === null) return;
    let current = true;
    archiveUsage().then(
      (u) => current && setUsage(u),
      () => current && setUsage(null),
    );
    return () => {
      current = false;
    };
  }, [entries]);

  return (
    <div className={spaceRow}>
      <Layers size={15} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0, color: "muted" })} />
      {usage && (
        <span className={css({ color: "muted", truncate: true, minW: 0 })}>
          Copie delle stampe: <b className={css({ color: "text", fontWeight: 700, fontVariantNumeric: "tabular-nums" })}>{usageSize(usage.bytes)}</b>
        </span>
      )}
      <label htmlFor={selectId} className={css({ ml: "auto", whiteSpace: "nowrap", color: "muted" })}>
        Tienile per
      </label>
      <span className={css({ position: "relative", display: "inline-flex", flexShrink: 0 })}>
        <select
          id={selectId}
          className={keepSelect}
          value={keepPrints === null ? "" : String(keepPrints)}
          disabled={pruning}
          onChange={(e) => void setKeepPrints(e.target.value === "30" ? 30 : e.target.value === "90" ? 90 : null)}
        >
          {KEEP_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" className={selectChevron} />
      </span>
    </div>
  );
}

/** Una scheda della griglia: miniatura, nome e cosa è. Un clic la sceglie */
function DocCard({ entry, selected, onSelect }: { entry: ArchiveEntry; selected: boolean; onSelect: () => void }) {
  const title = documentTitle(entry);
  const copies = copiesOf(entry);
  return (
    <button type="button" aria-pressed={selected} onClick={onSelect} className={docCard}>
      <span className={css({ h: "124px", display: "grid", placeItems: "center", bg: "soft", borderRadius: "8px" })}>
        <span className={css({ position: "relative", display: "flex" })}>
          <Thumb entry={entry} height={110} />
          {copies > 1 && (
            <span role="img" aria-label={`${copies} copie`} className={copiesBadge}>
              ×{copies}
            </span>
          )}
        </span>
      </span>
      <span className={css({ display: "block", minW: 0 })}>
        <b data-selectable className={css({ display: "block", fontSize: "14px", fontWeight: 700, truncate: true })} title={title}>
          {title}
        </b>
        <span className={css({ fontSize: "13px", color: "muted" })}>{cardLine(entry)}</span>
      </span>
    </button>
  );
}

/**
 * La prima pagina (scan_preview) sul foglio disegnato. Il foglio c'è subito,
 * con le sue righe: l'anteprima ci arriva sopra e non sposta niente. Se non
 * si legge restano le righe, il segnaposto. Una stampa di più copie ha un
 * altro foglio dietro, un po' girato.
 */
function Thumb({ entry, height }: { entry: ArchiveEntry; height: number }) {
  const preview = useCachedPreview(thumbs, entry.id);
  const sheet = (
    <PageGlyph height={height}>
      {preview && (
        <img
          src={preview}
          alt=""
          className={css({ position: "absolute", inset: 0, w: "100%", h: "100%", objectFit: "cover", display: "block" })}
        />
      )}
    </PageGlyph>
  );
  if (copiesOf(entry) < 2) return sheet;
  return (
    <span data-sheets="2" className={css({ position: "relative", display: "flex" })}>
      <span aria-hidden="true" className={css({ position: "absolute", left: "8px", top: "-5px", transform: "rotate(4deg)" })}>
        <PageGlyph height={height} />
      </span>
      <span className={css({ position: "relative" })}>{sheet}</span>
    </span>
  );
}

/** Il foglio disegnato con le sue righe (.sheet e .ln delle tavole), alto `height` px */
function PageGlyph({ height, children }: { height: number; children?: ReactNode }) {
  return (
    <span aria-hidden="true" className={glyph} style={{ height }}>
      <span className={css({ display: "flex", flexDirection: "column", gap: "3px", p: "7px 6px" })}>
        <b className={css(lineRaw, { h: "3px", w: "60%", bg: "popover.sheetHeading" })} />
        <b className={css(lineRaw, { h: "2px" })} />
        <b className={css(lineRaw, { h: "2px" })} />
        <b className={css(lineRaw, { h: "2px", w: "70%" })} />
      </span>
      {children}
    </span>
  );
}

/** Le righe dei dati, nome a sinistra e valore a destra */
function DetailRows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className={css({ m: 0 })}>
      {rows.map(([dt, dd]) => (
        <div key={dt} className={detailRow}>
          <dt className={css({ color: "muted" })}>{dt}</dt>
          <dd data-selectable className={css({ m: 0, fontWeight: 550, fontVariantNumeric: "tabular-nums", truncate: true, minW: 0 })} title={dd}>
            {dd}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** L'anteprima grande del pannello: la prima pagina sul tavolo */
function PanelPreview({ entry }: { entry: ArchiveEntry }) {
  const preview = useCachedPreview(thumbs, entry.id);
  return (
    <div className={panelPreview}>
      <span className={css({ position: "relative", display: "block", w: "150px", h: "200px", bg: "paper", borderRadius: "sheet", boxShadow: "paper", overflow: "hidden" })}>
        {preview && <img src={preview} alt="" className={css({ display: "block", w: "100%", h: "100%", objectFit: "contain" })} />}
      </span>
    </div>
  );
}

interface DetailsProps {
  entry: ArchiveEntry;
  archive: ArchiveState;
  now: number;
  /** Elimina: chiede prima del Cestino. `button` riprende il fuoco con Annulla */
  onTrash: (entry: ArchiveEntry, button: HTMLButtonElement) => void;
}

/**
 * La parte comune dei due pannelli: anteprima, nome con Rinomina (o il campo
 * del nome), quando, le righe e i comandi; Elimina apre la domanda sul Cestino.
 */
function DetailsPanel({
  entry,
  archive,
  now,
  onTrash,
  rows,
  note,
  primary,
  secondary,
}: DetailsProps & { rows: ReactNode; note?: ReactNode; primary: ReactNode; secondary: ReactNode }) {
  const title = documentTitle(entry);
  const [renaming, setRenaming] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);
  const when = <span className={css({ fontSize: "13px", color: "muted" })}>{whenLine(entry, now)}</span>;
  return (
    <section aria-label="Documento scelto" className={panel}>
      <PanelPreview entry={entry} />
      {renaming ? (
        <div>
          <RenameForm
            entry={entry}
            archive={archive}
            onClose={() => {
              setRenaming(false);
              requestAnimationFrame(() => renameButton.current?.focus());
            }}
          />
          {when}
        </div>
      ) : (
        <div>
          <span className={css({ display: "flex", alignItems: "center", gap: "8px", minW: 0 })}>
            <h3 data-selectable className={css({ m: 0, fontSize: "18px", fontWeight: 700, lineHeight: 1.4, truncate: true, minW: 0 })} title={title}>
              {title}
            </h3>
            <button ref={renameButton} type="button" className={renameIcon} aria-label="Rinomina" title="Rinomina" onClick={() => setRenaming(true)}>
              <SlidersHorizontal size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          </span>
          {when}
        </div>
      )}
      {rows}
      {note}
      <div className={css({ mt: "auto", display: "flex", flexDirection: "column", gap: "8px" })}>
        {primary}
        <div className={css({ display: "flex", gap: "8px" })}>
          {secondary}
          <ShareButton id={entry.id} archive={archive} />
          <button type="button" className={iconButton} aria-label="Mostra nel Finder" title="Mostra nel Finder" onClick={() => void revealEntry(entry.id).then(archive.report)}>
            <FolderOpen size={16} strokeWidth={2} aria-hidden="true" />
          </button>
          <button type="button" className={iconButtonDanger} aria-label="Elimina" title="Elimina" onClick={(e) => onTrash(entry, e.currentTarget)}>
            <Trash size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}

/** Il pannello a destra con la scansione scelta: i suoi dati, Apri e Stampa */
function ScanDetails({ onOpen, openOff, ...props }: DetailsProps & { onOpen: OnOpenDocument; openOff?: string }) {
  const { entry } = props;
  // Mentre si leggono i file: un clic solo, e la rotella sul pulsante
  const [opening, setOpening] = useState<string | null>(null);
  const open = (opener: string) => {
    if (opening) return;
    setOpening(opener);
    void onOpen(entry.id, opener).finally(() => setOpening(null));
  };
  return (
    <DetailsPanel
      {...props}
      rows={<DetailRows rows={scanRows(entry)} />}
      primary={
        <button type="button" className={buttonBig} data-opener={OPEN_BUTTON} disabled={!!openOff} title={openOff} onClick={() => open(OPEN_BUTTON)}>
          {opening === OPEN_BUTTON && <Spinner size={16} />}
          Apri
        </button>
      }
      secondary={
        <button
          type="button"
          className={buttonSecondaryWide}
          data-opener={PRINT_BUTTON}
          disabled={!!openOff}
          title={openOff}
          onClick={() => open(PRINT_BUTTON)}
        >
          {opening === PRINT_BUTTON ? <Spinner size={16} /> : <Printer size={16} strokeWidth={2} aria-hidden="true" />}
          Stampa
        </button>
      }
    />
  );
}

/**
 * Le impostazioni di una stampa, lette da print_settings quando la si
 * sceglie: undefined mentre arrivano, null se non si leggono.
 */
function usePrintSettingsRows(id: string): [string, string][] | null | undefined {
  const [rows, setRows] = useState<[string, string][] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    printSettings(id).then(
      (text) => live && setRows(printSettingsRows(parsePrintRecord(text))),
      () => live && setRows(null),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return rows;
}

/**
 * Il pannello a destra con la stampa scelta: le impostazioni usate, la nota
 * sulla copia salvata e i comandi. Ristampa così e Cambia e stampa sono spenti
 * durante una stampa.
 */
function PrintDetails({ onReprint, reprintOff, ...props }: DetailsProps & { onReprint: OnReprint; reprintOff?: string }) {
  const { entry } = props;
  const rows = usePrintSettingsRows(entry.id);
  // Ristampa così e Cambia e stampa: se la stampa non si rilegge, l'errore resta nel pannello
  const [error, setError] = useState<string | null>(null);
  const { busy, reprint } = useReprint(onReprint, setError);
  const off = !!reprintOff || !!busy;
  return (
    <DetailsPanel
      {...props}
      rows={
        rows === null ? (
          <p className={css({ m: 0, fontSize: "13px", color: "muted" })}>Impostazioni non disponibili</p>
        ) : (
          rows && <DetailRows rows={rows} />
        )
      }
      note={
        <>
          <p className={css({ m: 0, fontSize: "12.5px", color: "muted" })}>Ne ho tenuto una copia: la ristampi anche se sposti o cancelli il file originale.</p>
          <Unfold open={!!error} gap={14}>
            <p role="alert" data-selectable className={css({ m: 0, fontSize: "13px", color: "error" })}>
              {error}
            </p>
          </Unfold>
        </>
      }
      primary={
        <button type="button" className={buttonBig} disabled={off} title={reprintOff} onClick={() => void reprint(entry.id, true)}>
          {busy?.auto ? <Spinner size={16} /> : <Printer size={16} strokeWidth={2} aria-hidden="true" />}
          Ristampa così
        </button>
      }
      secondary={
        <button type="button" className={buttonSecondaryWide} disabled={off} title={reprintOff} onClick={() => void reprint(entry.id, false)}>
          {busy && !busy.auto && <Spinner size={16} />}
          Cambia e stampa
        </button>
      }
    />
  );
}

/**
 * Condividi di un documento: il pannello di condivisione del Mac sui suoi
 * file, sopra il pulsante. L'errore va nella riga dei messaggi di Documenti.
 */
function ShareButton({ id, archive }: { id: string; archive: ArchiveState }) {
  const [sharing, setSharing] = useState(false);
  // Un clic solo: il secondo, prima che React ridisegni il pulsante, non riparte
  const busy = useRef(false);
  const { report } = archive;
  const onShare = (button: HTMLElement) => {
    if (busy.current) return;
    busy.current = true;
    setSharing(true);
    report(null);
    void shareEntry(id, anchorOf(button))
      .then((error) => error && report(error))
      .finally(() => {
        busy.current = false;
        setSharing(false);
      });
  };
  return (
    <button type="button" className={iconButton} aria-label="Condividi" aria-busy={sharing} onClick={(e) => onShare(e.currentTarget)}>
      {sharing ? <Spinner size={16} /> : <Share size={16} strokeWidth={2} aria-hidden="true" />}
    </button>
  );
}

/**
 * Il campo del nome al posto del nome: Rinomina o Invio lo mandano a
 * rename_document; Esc o Annulla chiudono senza mandarlo. Un nome già usato
 * da un altro documento si vede mentre si scrive, e Rinomina non parte;
 * l'errore, del campo o di Rust, resta sotto il campo.
 */
function RenameForm({ entry, archive, onClose }: { entry: ArchiveEntry; archive: ArchiveState; onClose: () => void }) {
  const id = useId();
  const [value, setValue] = useState(entry.name);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const taken = isNameTaken(archive.entries ?? [], entry.id, value);
  const shown = taken ? "C'è già un documento con questo nome" : error;

  // Il campo si apre con il nome già scelto: si scrive subito quello nuovo
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Un secondo Invio mentre salva non parte due volte
    if (saving || taken) return;
    const name = value.trim();
    if (!isValidDocumentName(name)) {
      setError("Nome non valido");
      return;
    }
    if (name === entry.name) {
      onClose();
      return;
    }
    setSaving(true);
    const failed = await archive.rename(entry.id, name);
    if (failed === null) {
      onClose();
      return;
    }
    setError(failed);
    setSaving(false);
    input.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && !saving) {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <input
        ref={input}
        id={id}
        type="text"
        aria-label="Nome"
        className={nameField}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onKeyDown={onKeyDown}
        readOnly={saving}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={shown ? true : undefined}
        aria-describedby={shown ? `${id}-errore` : undefined}
      />
      <Unfold open={!!shown}>
        <p id={`${id}-errore`} role="alert" data-selectable className={fieldError}>
          <CircleAlert size={14} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
          {shown}
        </p>
      </Unfold>
      <div className={css({ display: "flex", gap: "8px", mt: "8px" })}>
        <button type="button" className={buttonGhostTight} disabled={saving} onClick={onClose}>
          Annulla
        </button>
        {/* Con il nome già usato resta del suo colore, come nella tavola, ma non parte (aria-disabled) */}
        <button type="submit" className={buttonPrimarySmall} disabled={saving} aria-disabled={taken || undefined}>
          {saving && <Spinner />}
          Rinomina
        </button>
      </div>
    </form>
  );
}

/**
 * La domanda prima del Cestino, in basso a destra sopra il pannello: Annulla
 * o Esc la chiudono senza toccare il documento.
 */
function TrashQuestion({
  entry,
  onCancel,
  onConfirm,
}: {
  entry: ArchiveEntry | null;
  onCancel: () => void;
  onConfirm: (entry: ArchiveEntry) => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const open = entry !== null;
  useEffect(() => {
    if (open) box.current?.focus({ preventScroll: true });
  }, [open]);
  return (
    <Popover
      open={open}
      from="below"
      ref={box}
      role="alertdialog"
      aria-labelledby={`${id}-titolo`}
      aria-describedby={`${id}-testo`}
      tabIndex={-1}
      className={trashBox}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <b id={`${id}-titolo`} className={css({ display: "block", fontWeight: 700 })}>
        Spostare nel Cestino?
      </b>
      <span id={`${id}-testo`} className={css({ fontSize: "13px", color: "muted" })}>
        {entry && documentTitle(entry)} va nel Cestino del Mac: la recuperi da lì finché non lo svuoti.
      </span>
      <div className={css({ display: "flex", justifyContent: "flex-end", gap: "8px", mt: "14px" })}>
        <button type="button" className={buttonGhost} onClick={onCancel}>
          Annulla
        </button>
        <button type="button" className={buttonDanger} onClick={() => entry && onConfirm(entry)}>
          Sposta nel Cestino
        </button>
      </div>
    </Popover>
  );
}

/** In basso, per 6 secondi: il documento è nel Cestino, con Annulla che lo rimette */
function TrashNotice({ trashed, onUndo }: { trashed: Trashed | null; onUndo: () => void }) {
  return (
    <Popover open={trashed !== null} from="below" centered role="status" className={toast}>
      <Trash size={16} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0, color: "onPrimary.muted" })} />
      <span>{trashed?.name} è nel Cestino</span>
      <button type="button" className={toastButton} onClick={onUndo}>
        Annulla
      </button>
    </Popover>
  );
}

/** Il pannello senza un documento scelto: stessa larghezza, la lista non si muove */
function Invite() {
  const small = (accent: boolean) => (
    <span className={smallSheet}>
      <b data-drawn className={css(lineRaw, { h: "3px", w: "60%", bg: "popover.sheetHeading" })} />
      <b data-drawn className={css(lineRaw, { h: "2px" })} />
      <b data-drawn className={css(lineRaw, { h: "2px" })} />
      {accent && <b data-drawn className={css(lineRaw, { h: "7px", w: "40%", bg: "error", opacity: 0.7 })} />}
      <b data-drawn className={css(lineRaw, { h: "2px", w: "70%" })} />
    </span>
  );
  return (
    <section aria-label="Documento scelto" className={css(panelRaw, { p: "22px 20px", alignItems: "center", justifyContent: "center", textAlign: "center", gap: "10px" })}>
      <span aria-hidden="true" className={css({ display: "flex", opacity: 0.7 })}>
        {small(false)}
        <span className={css({ ml: "-16px", mt: "10px", display: "flex" })}>{small(true)}</span>
      </span>
      <b className={css({ fontWeight: 700 })}>Scegli un documento</b>
      <span className={css({ fontSize: "13px", color: "muted", maxW: "24ch" })}>Qui vedi l'anteprima e i comandi per riaprirlo o ristamparlo.</span>
    </section>
  );
}

/** La ricerca senza risultati, al posto dell'elenco; con un filtro, «Cerca in Tutti» */
function NoResults({ query, onAll }: { query: string; onAll?: () => void }) {
  return (
    <div className={css({ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" })}>
      <Search size={30} strokeWidth={2} aria-hidden="true" className={css({ color: "pill.arrow" })} />
      <b className={css({ fontSize: "17px", fontWeight: 700 })}>{`Nessun documento con «${query}» nel nome`}</b>
      <span className={css({ color: "muted" })}>{onAll ? "Prova con una parte del nome, o cerca in Tutti." : "Prova con una parte del nome."}</span>
      {onAll && (
        <button type="button" className={cx(buttonSecondary, css({ mt: "8px" }))} onClick={onAll}>
          Cerca in Tutti
        </button>
      )}
    </div>
  );
}

/** L'archivio vuoto, al primo uso: cosa ci finisce, Scansiona un foglio e Stampa un file */
function FirstUse({ onScan, onPrint }: { onScan: () => void; onPrint: () => void }) {
  const sheet = (style: { left: number; top: number; rotate: number }) => (
    <span className={bigSheet} style={{ left: style.left, top: style.top, transform: `rotate(${style.rotate}deg)` }}>
      <span className={css({ display: "flex", flexDirection: "column", gap: "9px" })}>
        <b data-drawn className={css(lineRaw, { h: "9px", w: "48%", bg: "popover.sheetHeading", mb: "6px" })} />
        {[100, 92, 96, 70, 100, 88, 94].map((w, i) => (
          <b data-drawn key={i} className={css(lineRaw, { h: "4px" })} style={{ width: `${w}%` }} />
        ))}
      </span>
    </span>
  );
  return (
    <div className={css({ flex: 1, display: "grid", placeItems: "center" })}>
      <div className={css({ display: "flex", alignItems: "center", gap: "36px", maxW: "640px" })}>
        <span aria-hidden="true" className={css({ position: "relative", w: "170px", h: "190px", flex: "none" })}>
          {sheet({ left: 0, top: 20, rotate: -6 })}
          {sheet({ left: 48, top: 0, rotate: 5 })}
        </span>
        <div>
          <h3 className={css({ m: 0, fontSize: "22px", fontWeight: 650, letterSpacing: "-.005em", lineHeight: 1.4, textWrap: "wrap" })}>Qui finisce tutto quello che fai con PrintDesk</h3>
          <p className={css({ m: "8px 0 18px", color: "muted" })}>
            Le scansioni restano finché non le elimini. Le stampe si tengono per 90 giorni, così le ristampi uguali con un clic.
          </p>
          <div className={css({ display: "flex", gap: "10px" })}>
            <button type="button" className={buttonPrimary} onClick={onScan}>
              <ScanLine size={16} strokeWidth={2} aria-hidden="true" />
              Scansiona un foglio
            </button>
            <button type="button" className={buttonSecondary} onClick={onPrint}>
              <Printer size={16} strokeWidth={2} aria-hidden="true" />
              Stampa un file
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ——— Stili ———

/** La pagina accanto alla barra laterale, sotto la barra del titolo: l'elenco e il pannello largo 320 px */
const page = css({
  // La domanda sul Cestino si appoggia al suo angolo in basso a destra
  position: "relative",
  display: "flex",
  h: "100%",
  minW: 0,
  minH: 0,
  overflow: "hidden",
  bg: "zone",
  fontSize: "15px",
  lineHeight: 1.4,
});

/** La `.body` delle tavole con l'elenco */
const body = css({
  flex: 1,
  minW: 0,
  minH: 0,
  display: "flex",
  flexDirection: "column",
  gap: "18px",
  p: "26px 32px 18px",
  overflow: "hidden",
});

/** La `.body` della tavola cp/documenti-vuoti */
const emptyBody = css({
  flex: 1,
  minW: 0,
  minH: 0,
  display: "flex",
  flexDirection: "column",
  gap: "22px",
  p: "32px 40px",
  overflow: "hidden",
});

const pageTitle = css(titleRaw, {
  m: 0,
  fontSize: "30px",
  fontWeight: 700,
  letterSpacing: "-.02em",
  lineHeight: 1.1,
  fontVariationSettings: '"opsz" 72',
});

const searchField = css({
  boxSizing: "border-box",
  w: "220px",
  h: "34px",
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  gap: "8px",
  px: "10px",
  bg: "ctl.field",
  borderRadius: "field",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  color: "muted",
  fontSize: "14px",
  cursor: "text",
  "&:hover:not(:focus-within)": { boxShadow: "inset 0 0 0 1px {colors.ctl.fieldLineHover}" },
  _focusWithin: { boxShadow: "inset 0 0 0 2px {colors.focusRing}" },
});

const searchInput = css({
  flex: 1,
  minW: 0,
  border: 0,
  p: 0,
  m: 0,
  bg: "transparent",
  color: "text",
  fontSize: "14px",
  lineHeight: 1.4,
  appearance: "none",
  outline: "none",
  _placeholder: { color: "muted", opacity: 1 },
  _focusVisible: { outline: "none" },
  "&::-webkit-search-decoration": { appearance: "none" },
  "&::-webkit-search-cancel-button": { appearance: "none" },
});

/** I filtri: la `.seg` delle tavole */
const seg = css({ display: "inline-flex", p: "2px", borderRadius: "8px", bg: "soft" });
const segOption = css({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  h: "28px",
  px: "11px",
  border: 0,
  borderRadius: "6px",
  bg: "transparent",
  fontSize: "13px",
  fontWeight: "medium",
  color: "ctl.segText",
  whiteSpace: "nowrap",
  transition: "background .15s, color .15s",
  "&:hover": { bg: "ctl.segHover", color: "text" },
  "&:active, &:active:hover": { bg: "ctl.segActive", color: "ctl.segActiveText" },
  "&[aria-pressed=true], &[aria-pressed=true]:hover": {
    bg: "ctl.segOn",
    color: "ctl.segOnText",
    fontWeight: "semibold",
    boxShadow: { base: "0 1px 2px rgba(34,38,31,.16)", _dark: "0 1px 2px rgba(0,0,0,.4)" },
  },
});

/** Il numero accanto al filtro: grigio anche sul filtro scelto, con il suo spazio ai lati (la `.seg span` della tavola) */
const segCount = css({
  px: "11px",
  fontWeight: "medium",
  color: "ctl.segText",
  fontVariantNumeric: "tabular-nums",
  // Al buio il filtro scelto è più chiaro: il numero prende il colore del testo
  _dark: { "[aria-pressed=true] > &": { color: "text" } },
});

/** L'elenco che scorre: sporge di 14 px ai lati per le schede (−12 px) e il loro anello (2 px) */
const groupsScroll = css({
  flex: 1,
  minH: 0,
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
  gap: "18px",
  m: "-2px -14px",
  p: "2px 14px",
});

const groupTitle = css({ m: 0, fontSize: "15px", fontWeight: 650, letterSpacing: "-.005em", color: "muted" });

const grid = css({ m: "0 -12px", p: 0, listStyle: "none", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "4px" });

const docCard = css({
  w: "100%",
  border: 0,
  bg: "transparent",
  color: "text",
  borderRadius: "12px",
  p: "12px",
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  textAlign: "left",
  fontSize: "15px",
  lineHeight: 1.4,
  transition: "background .15s, box-shadow .15s",
  "&:hover": { bg: "ctl.rowHover" },
  "&[aria-pressed=true], &[aria-pressed=true]:hover": { bg: "card", boxShadow: "0 0 0 2px {colors.primary}" },
});

/** "×2" sul foglio di una stampa di più copie */
const copiesBadge = css({
  position: "absolute",
  right: "-8px",
  bottom: "-6px",
  bg: "ctl.primaryActive",
  color: "onPrimary",
  borderRadius: "pill",
  fontSize: "11.5px",
  fontWeight: 700,
  p: "1px 7px",
  lineHeight: 1.4,
  fontVariantNumeric: "tabular-nums",
});

const glyph = css({
  position: "relative",
  display: "block",
  flex: "none",
  aspectRatio: "84 / 110",
  borderRadius: "sheet",
  bg: "paper",
  boxShadow: "0 0 0 1px {colors.popover.sheetEdge}",
  overflow: "hidden",
});

const lineRaw = css.raw({ display: "block", flex: "none", h: "4px", w: "100%", bg: "popover.sheetLine", borderRadius: "1px" });

/** La riga dello spazio, in fondo all'elenco */
const spaceRow = css({
  mt: "auto",
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  gap: "10px",
  pt: "12px",
  borderTop: "1px solid {colors.divider}",
  fontSize: "13px",
});

/** «Tienile per»: la `.sel` delle tavole, con la freccia disegnata sopra il menu nativo */
const keepSelect = css({
  appearance: "none",
  h: "30px",
  pl: "10px",
  pr: "30px",
  border: 0,
  borderRadius: "7px",
  bg: "ctl.surface",
  color: "text",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  fontSize: "13.5px",
  "&:hover:enabled": { bg: "ctl.menuHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  _disabled: { bg: "ctl.fieldOff", color: "ctl.offText", boxShadow: "inset 0 0 0 1px {colors.divider}", cursor: "not-allowed" },
});
const selectChevron = css({ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", pointerEvents: "none" });

const panelRaw = css.raw({
  position: "relative",
  w: "320px",
  flex: "none",
  bg: "card",
  borderLeft: "1px solid {colors.divider}",
  display: "flex",
  flexDirection: "column",
  minH: 0,
  overflow: "hidden",
});
/** Il pannello del documento scelto (`.insp` delle tavole) */
const panel = css(panelRaw, { p: "22px 20px 18px", gap: "14px" });

/** L'anteprima: alta 226 px, si stringe fino al foglio di 200 se il pannello non basta */
const panelPreview = css({ display: "grid", placeItems: "center", h: "226px", minH: "200px", flexShrink: 1, bg: "zone", borderRadius: "10px" });

const detailRow = css({
  display: "flex",
  justifyContent: "space-between",
  gap: "12px",
  py: "7px",
  borderBottom: "1px solid {colors.divider}",
  fontSize: "13.5px",
});

const renameIcon = css({
  display: "flex",
  flexShrink: 0,
  p: 0,
  border: 0,
  bg: "transparent",
  color: "muted",
  borderRadius: "4px",
  transition: "color .15s",
  // Sopra e premuto cambia il colore dell'icona, come i pulsanti di testo della tavola Stati
  "&:hover": { color: "ctl.ghostHover" },
  "&:active, &:active:hover": { color: "ctl.ghostActive" },
});

// I pulsanti delle tavole (`.btn`): 38 px, 14 px semibold, angoli di 8
const btnRaw = css.raw({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  h: "38px",
  px: "16px",
  border: 0,
  borderRadius: "button",
  fontSize: "14px",
  fontWeight: "semibold",
  lineHeight: 1.4,
  whiteSpace: "nowrap",
  transition: "background .15s, box-shadow .15s",
  // Solo spento davvero: _disabled di Panda prende anche aria-disabled (Rinomina con il nome già usato)
  "&:disabled": { bg: "ctl.off", color: "ctl.offText", boxShadow: "none", cursor: "not-allowed" },
});
const primaryRaw = css.raw(btnRaw, {
  bg: "primary",
  color: "onPrimary",
  "&:hover:enabled:not([aria-disabled=true])": { bg: "primaryHover" },
  "&:active:enabled:not([aria-disabled=true])": { bg: "ctl.primaryActive" },
  "&[aria-disabled=true]": { cursor: "not-allowed" },
});
const buttonPrimary = css(primaryRaw);
/** Rinomina accanto ad Annulla: alto 32 */
const buttonPrimarySmall = css(primaryRaw, { h: "32px" });
const buttonBig = css(primaryRaw, { w: "100%", h: "46px", fontSize: "15px", px: "20px" });
const secondaryRaw = css.raw(btnRaw, {
  bg: "ctl.surface",
  color: "text",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  "&:hover:enabled": { bg: "ctl.secondaryHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&:active:enabled": { bg: "ctl.secondaryActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
});
const buttonSecondary = css(secondaryRaw);
const buttonSecondaryWide = css(secondaryRaw, { flex: 1 });
const iconButtonRaw = css.raw(secondaryRaw, { w: "38px", px: 0, flexShrink: 0 });
const iconButton = css(iconButtonRaw);
const iconButtonDanger = css(iconButtonRaw, { color: "error" });
const ghostRaw = css.raw(btnRaw, {
  bg: "transparent",
  color: "ctl.ghostText",
  px: "8px",
  transition: "color .15s",
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
});
const buttonGhost = css(ghostRaw);
/** Annulla accanto a Rinomina: senza margini, come nella tavola */
const buttonGhostTight = css(ghostRaw, { px: 0 });
const buttonDanger = css(btnRaw, {
  bg: "ctl.surface",
  color: "error",
  boxShadow: "inset 0 0 0 1px {colors.ctl.dangerLine}",
  "&:hover:enabled": { bg: "ctl.dangerHover" },
  "&:active:enabled": { bg: "ctl.dangerActive", boxShadow: "inset 0 0 0 1px {colors.ctl.dangerLineActive}" },
});

/** Il campo del nome: filetto, a fuoco del primario, rosso con un errore */
const nameField = css({
  boxSizing: "border-box",
  display: "block",
  w: "100%",
  h: "38px",
  px: "10px",
  border: 0,
  borderRadius: "8px",
  bg: "ctl.field",
  color: "text",
  fontSize: "15px",
  fontWeight: "semibold",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  outline: "none",
  "&:focus, &:focus-visible": { outline: "none", boxShadow: "inset 0 0 0 2px {colors.focusRing}" },
  "&[aria-invalid=true], &[aria-invalid=true]:focus": { boxShadow: "inset 0 0 0 2px {colors.error}" },
});
const fieldError = css({ m: "6px 0 0", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", color: "error" });

/** La domanda sul Cestino (`.pop` delle tavole) */
const trashBox = css({
  position: "absolute",
  right: "16px",
  bottom: "22px",
  w: "290px",
  zIndex: 5,
  bg: "popover.bg",
  borderRadius: "14px",
  boxShadow: "popover",
  p: "18px",
  textAlign: "left",
  outline: "none",
  _focusVisible: { outline: "none" },
});

/** L'avviso con Annulla, in basso al centro della finestra */
const toast = css({
  position: "fixed",
  left: "50%",
  bottom: "26px",
  transform: "translateX(-50%)",
  zIndex: 5,
  display: "flex",
  alignItems: "center",
  gap: "16px",
  p: "10px 10px 10px 16px",
  borderRadius: "10px",
  bg: "ctl.primaryActive",
  color: "onPrimary",
  fontSize: "14px",
  whiteSpace: "nowrap",
  boxShadow: "0 20px 40px -16px rgba(34,38,31,.6)",
});
const toastButton = css(btnRaw, { h: "30px", bg: "onPrimary.tint", color: "onPrimary", "&:hover": { bg: "onPrimary.badge" } });

const smallSheet = css({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  w: "46px",
  h: "60px",
  p: "7px 6px",
  flex: "none",
  bg: "paper",
  borderRadius: "sheet",
  boxShadow: "0 0 0 1px {colors.popover.sheetEdge}",
});

const bigSheet = css({
  position: "absolute",
  w: "120px",
  h: "160px",
  p: "14px",
  bg: "paper",
  borderRadius: "sheet",
  boxShadow: "deskSheet",
});
