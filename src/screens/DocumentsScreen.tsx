// Documenti (08-documenti): scansioni e stampe dell'archivio in miniatura,
// divise per giorno, con la ricerca per nome e i filtri. Scelta una
// scansione, il pannello a destra la mostra con Apri (nell'editor), Mostra nel
// Finder, Rinomina ed Elimina; scelta una stampa, con la copia salvata, le
// impostazioni usate (print_settings) e i comandi per ristamparla: Ristampa
// così e Cambia e stampa la riaprono nell'editor.
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  CalendarDays,
  Check,
  ExternalLink,
  FolderOpen,
  MousePointerClick,
  Pencil,
  Printer,
  ScanLine,
  Search,
  Share,
  SlidersHorizontal,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { MessageLine } from "../components/MessageLine";
import { css, cx } from "../../styled-system/css";
import { anchorOf, archiveUsage, printSettings, type ArchiveEntry, type ArchiveUsage } from "../api";
import {
  copiesOf,
  documentTitle,
  FILTERS,
  filterCounts,
  groupByDay,
  isPrint,
  isValidDocumentName,
  printedLine,
  printSettingsRows,
  usageText,
  visibleDocuments,
  type DocumentFilter,
} from "../lib/documents";
import { parsePrintRecord } from "../lib/printRecord";
import { fileLabel, formatBytes, formatWhen } from "../lib/scan";
import { revealEntry, shareEntry, type ArchiveState } from "../lib/useArchive";
import { useReprint, type OnReprint } from "../lib/useReprint";
import { createPreviewCache, useCachedPreview } from "../lib/usePreview";
import { plural } from "../lib/words";
import { buttonPrimary, buttonPrimaryBig, buttonSoft, field, iconTile, Spinner, titleRaw } from "../ui";

/**
 * Apre nell'editor il documento `id` (read_document). `openedBy`: il
 * data-opener del pulsante, dove torna il focus chiudendo l'editor. Se i file
 * non si leggono, il motivo va nella riga dei messaggi e la pagina resta com'è.
 */
export type OnOpenDocument = (id: string, openedBy: string) => Promise<void>;

interface Props {
  archive: ArchiveState;
  /** Porta alla Scansione, quando non c'è ancora niente */
  onScan: () => void;
  onReprint: OnReprint;
  /** Apri di una scansione: la porta nell'editor */
  onOpen: OnOpenDocument;
  /** Perché ora non si ristampa né si apre un documento: una stampa in corso */
  reprintOff?: string;
}

/** Il data-opener di Apri, che porta la scansione nell'editor */
const OPEN_BUTTON = "apri-documento";

/**
 * Le miniature delle schede e del pannello: una richiesta per scansione, poche
 * alla volta, riusate tra filtri, ricerca, pannello e visite alla pagina.
 */
const thumbs = createPreviewCache();

const FILTER_ICONS: Partial<Record<DocumentFilter, LucideIcon>> = {
  scansioni: ScanLine,
  stampe: Printer,
  settimana: CalendarDays,
};

export function DocumentsScreen({ archive, onScan, onReprint, onOpen, reprintOff }: Props) {
  const { entries, refresh } = archive;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DocumentFilter>("tutti");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // All'apertura si rilegge l'archivio (file cancellati dal Finder);
  // dopo ogni scansione la lista si aggiorna da sola.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // L'ora di adesso per i gruppi: si rilegge quando cambia l'elenco
  const now = useMemo(() => Date.now(), [entries]);
  const counts = useMemo(() => filterCounts(entries ?? [], now), [entries, now]);
  const groups = useMemo(() => groupByDay(visibleDocuments(entries ?? [], { filter, query }, now), now), [entries, filter, query, now]);
  // Una scansione eliminata (anche dal Finder) non resta scelta
  const selected = entries?.find((e) => e.id === selectedId) ?? null;

  // Ancora da leggere (succede solo nei primi istanti dopo l'avvio): solo il titolo
  if (entries === null || entries.length === 0) {
    return (
      <main className={page}>
        <section className={css(listRaw, { gridColumn: "1 / -1", pr: "28px" })}>
          <div className={bar}>
            <h2 className={pageTitle}>Documenti</h2>
          </div>
          {entries !== null && (
            <Notice
              title="Ancora nessun documento."
              text="Quello che scansioni con PrintDesk compare qui, dal più recente."
              action={
                <button type="button" className={buttonPrimary} onClick={onScan}>
                  <ScanLine size={16} strokeWidth={2} aria-hidden="true" />
                  Vai a Scansione
                </button>
              }
            />
          )}
          <div className={css({ mt: "auto", display: "flex", flexDirection: "column", gap: "14px" })}>
            {entries !== null && <SpaceRow archive={archive} />}
            <MessageLine error={archive.message} />
          </div>
        </section>
      </main>
    );
  }

  const empty =
    groups.length > 0 ? null : filter === "stampe" ? (
      <Notice title="Ancora nessuna stampa." text="Le stampe arrivano qui da quando si archiviano: quelle fatte prima non ci sono." />
    ) : counts[filter] === 0 ? (
      <Notice title="Niente di questa settimana." text="Le scansioni degli ultimi sette giorni compaiono qui." />
    ) : (
      <Notice title={`Nessun documento con «${query.trim()}» nel nome.`} text="Prova con una parte del nome, o scegli Tutti." />
    );

  return (
    <main className={page}>
      <section className={list} aria-label="Elenco dei documenti">
        <div className={bar}>
          <h2 className={pageTitle}>Documenti</h2>
          <label className={searchField}>
            <Search size={16} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cerca per nome…"
              aria-label="Cerca per nome"
              spellCheck={false}
              autoComplete="off"
              className={searchInput}
            />
          </label>
        </div>

        <div role="group" aria-label="Filtri" className={css({ display: "flex", gap: "6px", flexShrink: 0 })}>
          {FILTERS.map(({ id, label }) => {
            const Icon = FILTER_ICONS[id];
            return (
              <button key={id} type="button" aria-pressed={filter === id} className={chip} onClick={() => setFilter(id)}>
                {Icon && <Icon size={16} strokeWidth={2} aria-hidden="true" />}
                {label}{" "}
                <em className={css({ fontStyle: "normal", fontSize: "12px", opacity: 0.7 })}>{counts[id]}</em>
              </button>
            );
          })}
        </div>

        {/* Scorre solo questa parte: titolo, ricerca e filtri restano in vista.
            Il bordo di 3 px attorno lascia spazio all'anello della scheda scelta */}
        <div className={css({ flex: 1, minH: 0, overflowY: "auto", m: "-3px", p: "3px", display: "flex", flexDirection: "column", gap: "14px" })}>
          {empty}
          {groups.map((g) => (
            <section key={g.id} aria-labelledby={`giorno-${g.id}`} className={css({ display: "flex", flexDirection: "column", gap: "8px" })}>
              <h3 id={`giorno-${g.id}`} className={css({ m: 0, fontSize: "13px", fontWeight: "semibold", color: "muted" })}>
                {g.label}
              </h3>
              <ul className={css({ m: 0, p: 0, listStyle: "none", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "12px" })}>
                {g.entries.map((e) => (
                  <li key={e.id}>
                    <DocCard entry={e} selected={e.id === selectedId} onSelect={() => setSelectedId(e.id)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <SpaceRow archive={archive} />
        <MessageLine error={archive.message} />
      </section>

      {selected ? (
        isPrint(selected) ? (
          <PrintDetails key={selected.id} entry={selected} archive={archive} now={now} onReprint={onReprint} reprintOff={reprintOff} />
        ) : (
          <Details key={selected.id} entry={selected} archive={archive} onOpen={onOpen} openOff={reprintOff} />
        )
      ) : (
        <Invite />
      )}
    </main>
  );
}

/** Le voci di `Tieni le stampe per…`: il valore vuoto è «Sempre» */
const KEEP_CHOICES: { value: string; label: string }[] = [
  { value: "30", label: "30 giorni" },
  { value: "90", label: "90 giorni" },
  { value: "", label: "Sempre" },
];

/**
 * In fondo all'elenco: quanto occupano le copie delle stampe (archive_usage,
 * riletto a ogni cambio dell'elenco) e la scelta `Tieni le stampe per…`. Il
 * testo non è una riga di stato: quella resta MessageLine. Se lo spazio non
 * si legge la riga del testo non c'è, e la scelta resta.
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
    <div className={css({ display: "flex", alignItems: "center", gap: "12px", flexShrink: 0, minH: "32px" })}>
      {usage && <p className={css({ m: 0, fontSize: "13px", color: "muted", truncate: true, minW: 0 })}>{usageText(usage)}</p>}
      <span className={css({ ml: "auto", display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 })}>
        <label htmlFor={selectId} className={css({ fontSize: "13px", color: "muted" })}>
          Tieni le stampe per…
        </label>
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
      </span>
    </div>
  );
}

/** Una scheda della griglia: miniatura, nome e cosa è. Un clic la sceglie */
function DocCard({ entry, selected, onSelect }: { entry: ArchiveEntry; selected: boolean; onSelect: () => void }) {
  const print = isPrint(entry);
  const title = documentTitle(entry);
  const copies = copiesOf(entry);
  const Icon = print ? Printer : ScanLine;
  return (
    <button type="button" aria-pressed={selected} onClick={onSelect} className={selected ? docCardOn : docCard}>
      <span
        className={css({ position: "relative", h: "108px", bg: "zone", borderRadius: "10px", display: "flex", alignItems: "center", justifyContent: "center" })}
      >
        <Thumb entry={entry} height={88} />
        {copies > 1 && (
          <span role="img" aria-label={`${copies} copie`} className={copiesBadge}>
            ×{copies}
          </span>
        )}
      </span>
      <span className={css({ display: "flex", flexDirection: "column", minW: 0 })}>
        <span data-selectable className={css({ fontSize: "13px", fontWeight: "semibold", truncate: true })} title={title}>
          {title}
        </span>
        <span className={css({ fontSize: "12px", color: "muted", display: "flex", gap: "5px", alignItems: "center", minW: 0 })}>
          <Icon size={16} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
          <span className={css({ truncate: true })}>
            {print ? "Stampa" : "Scansione"} · {plural(entry.pages, "pagina", "pagine")}
          </span>
        </span>
      </span>
    </button>
  );
}

/**
 * La prima pagina (scan_preview) sul foglio disegnato. Il foglio c'è subito,
 * con le sue righe: l'anteprima ci arriva sopra e non sposta niente. Se non
 * si legge restano le righe, il segnaposto. Una stampa di più copie è un
 * foglio davanti a un altro, spostato in basso a destra (.thumb + .thumb del
 * design).
 */
function Thumb({ entry, height }: { entry: ArchiveEntry; height: number }) {
  const preview = useCachedPreview(thumbs, entry.id);
  const color = entry.color === "color";
  const sheet = (
    <PageGlyph color={color} height={height}>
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
  // Lo spostamento del foglio davanti, in proporzione: 23 e 6 px su 104 nel design
  const dx = Math.round(height * 0.22);
  const dy = Math.round(height * 0.06);
  return (
    <span aria-hidden="true" data-sheets="2" className={css({ position: "relative", display: "block", flex: "none" })} style={{ paddingRight: dx, paddingBottom: dy }}>
      <PageGlyph color={color} height={height} />
      <span className={css({ position: "absolute" })} style={{ left: dx, top: dy }}>
        {sheet}
      </span>
    </span>
  );
}

/**
 * Elimina con la conferma: il primo clic chiede, il secondo (entro 4 s)
 * elimina. Se va bene il pannello torna all'invito; altrimenti com'era.
 */
function useDelete(entry: ArchiveEntry, archive: ArchiveState) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onDelete = async () => {
    if (!confirming) {
      setConfirming(true);
      timer.current = window.setTimeout(() => setConfirming(false), 4000);
      return;
    }
    window.clearTimeout(timer.current);
    setDeleting(true);
    const ok = await archive.remove(entry.id);
    if (ok) thumbs.drop(entry.id);
    if (!ok) {
      setDeleting(false);
      setConfirming(false);
    }
  };
  return { confirming, deleting, onDelete };
}

/** Il cestino: secondo clic per confermare, senza cambiare misura */
function DeleteButton({ confirming, deleting, onDelete }: ReturnType<typeof useDelete>) {
  return (
    <button
      type="button"
      className={confirming ? iconButtonConfirm : iconButtonDanger}
      aria-label={confirming ? "Conferma: elimina" : "Elimina"}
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
  );
}

/** Il pannello a destra con la scansione scelta */
function Details({ entry, archive, onOpen, openOff }: { entry: ArchiveEntry; archive: ArchiveState; onOpen: OnOpenDocument; openOff?: string }) {
  const remove = useDelete(entry, archive);
  const { confirming, deleting } = remove;
  // Mentre si leggono i file: un clic solo, e la rotella al posto dell'icona
  const [opening, setOpening] = useState(false);
  const open = () => {
    if (opening) return;
    setOpening(true);
    void onOpen(entry.id, OPEN_BUTTON).finally(() => setOpening(false));
  };
  const [renaming, setRenaming] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);

  const rows: [string, string][] = [
    ["File", fileLabel(entry)],
    ["Formato", entry.format === "pdf" ? "PDF" : entry.files.length > 1 ? `JPG, ${entry.files.length} immagini` : "JPG"],
    ["Pagine", String(entry.pages)],
    ["Qualità", `${entry.resolution} dpi`],
    ["Colore", entry.color === "color" ? "A colori" : "In grigi"],
    ["Dimensione", formatBytes(entry.bytes)],
  ];

  return (
    <section aria-label="Documento scelto" className={panel}>
      <div className={css({ h: "130px", flex: "none", bg: "zone", borderRadius: "14px", display: "flex", alignItems: "center", justifyContent: "center" })}>
        <Thumb entry={entry} height={104} />
      </div>
      <div className={css({ minW: 0 })}>
        <h3 data-selectable className={css({ m: 0, fontSize: "19px", fontWeight: "semibold", truncate: true })} title={entry.name}>
          {entry.name}
        </h3>
        <div aria-live="polite" className={css({ fontSize: "12px", mt: "2px", truncate: true, color: confirming ? "error" : "muted" })}>
          {confirming ? "Clicca di nuovo il cestino per eliminarla dal Mac." : `Scansione · ${formatWhen(entry.createdAt)}`}
        </div>
      </div>
      {renaming && (
        <RenameForm
          entry={entry}
          archive={archive}
          onClose={() => {
            setRenaming(false);
            renameButton.current?.focus();
          }}
        />
      )}
      <div className={sectionLabel}>Dettagli</div>
      <DetailRows rows={rows} />
      <div className={css({ mt: "auto", display: "flex", flexDirection: "column", gap: "8px" })}>
        <button
          type="button"
          className={buttonPrimaryBig}
          data-opener={OPEN_BUTTON}
          disabled={!!openOff || deleting}
          title={openOff}
          onClick={open}
        >
          {opening ? <Spinner size={18} /> : <ExternalLink size={18} strokeWidth={2} aria-hidden="true" />}
          Apri
        </button>
        <div className={css({ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" })}>
          <button type="button" className={iconButton} aria-label="Mostra nel Finder" title="Mostra nel Finder" onClick={() => void revealEntry(entry.id).then(archive.report)}>
            <FolderOpen size={17} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            ref={renameButton}
            type="button"
            className={iconButton}
            aria-label="Rinomina"
            title="Rinomina"
            aria-expanded={renaming}
            disabled={deleting}
            onClick={() => setRenaming(true)}
          >
            <Pencil size={17} strokeWidth={2} aria-hidden="true" />
          </button>
          <DeleteButton {...remove} />
        </div>
      </div>
    </section>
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
 * Il pannello a destra con la stampa scelta (08-documenti): la copia del
 * file, le impostazioni usate e i comandi. Ristampa così e Cambia e stampa
 * sono spenti durante una stampa. Condividi apre il pannello del Mac sui
 * file della stampa.
 */
function PrintDetails({
  entry,
  archive,
  now,
  onReprint,
  reprintOff,
}: {
  entry: ArchiveEntry;
  archive: ArchiveState;
  now: number;
  onReprint: OnReprint;
  reprintOff?: string;
}) {
  const remove = useDelete(entry, archive);
  const rows = usePrintSettingsRows(entry.id);
  const title = documentTitle(entry);
  // Ristampa così e Cambia e stampa: se la stampa non si rilegge, l'errore resta nel pannello
  const [error, setError] = useState<string | null>(null);
  const { busy, reprint } = useReprint(onReprint, setError);
  const off = !!reprintOff || !!busy || remove.deleting;
  return (
    <section aria-label="Documento scelto" className={panel}>
      <div className={css({ h: "130px", flex: "none", bg: "zone", borderRadius: "14px", display: "flex", alignItems: "center", justifyContent: "center" })}>
        <Thumb entry={entry} height={104} />
      </div>
      {/* L'interlinea del design (normal): è la parte confrontata con l'artboard (e2e/design/T4.spec.ts) */}
      <div className={css({ minW: 0, lineHeight: "normal" })}>
        <h3 data-selectable className={css({ m: 0, fontSize: "19px", fontWeight: "semibold", truncate: true })} title={title}>
          {title}
        </h3>
        <div aria-live="polite" className={css({ fontSize: "12px", mt: "2px", truncate: true, color: remove.confirming ? "error" : "muted" })}>
          {remove.confirming ? "Clicca di nuovo il cestino per eliminarla dal Mac." : printedLine(entry, now)}
        </div>
      </div>
      <p className={copyNote}>
        <Check size={16} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
        <span>
          <b className={css({ fontWeight: "semibold" })}>Copia del file salvata.</b> Ristampa funziona anche se sposti o cancelli l'originale.
        </span>
      </p>
      <div className={sectionLabel}>Impostazioni usate</div>
      {rows === null ? (
        <p className={css({ m: 0, fontSize: "13px", color: "muted" })}>Impostazioni non disponibili</p>
      ) : (
        rows && <DetailRows rows={rows} />
      )}
      <div className={css({ mt: "auto", display: "flex", flexDirection: "column", gap: "8px" })}>
        {error && (
          <p role="alert" data-selectable className={css({ m: 0, fontSize: "13px", color: "error", lineHeight: 1.45 })}>
            {error}
          </p>
        )}
        <button type="button" className={buttonPrimaryBig} disabled={off} title={reprintOff} onClick={() => void reprint(entry.id, true)}>
          {busy?.auto ? <Spinner size={18} /> : <Printer size={18} strokeWidth={2} aria-hidden="true" />}
          Ristampa così
        </button>
        <button type="button" className={cx(buttonSoft, css({ w: "100%" }))} disabled={off} title={reprintOff} onClick={() => void reprint(entry.id, false)}>
          {busy && !busy.auto ? <Spinner size={16} /> : <SlidersHorizontal size={16} strokeWidth={2} aria-hidden="true" />}
          Cambia e stampa
        </button>
        <div className={css({ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" })}>
          <ShareButton id={entry.id} archive={archive} />
          <button type="button" className={iconButton} aria-label="Mostra nel Finder" title="Mostra nel Finder" onClick={() => void revealEntry(entry.id).then(archive.report)}>
            <FolderOpen size={17} strokeWidth={2} aria-hidden="true" />
          </button>
          <DeleteButton {...remove} />
        </div>
      </div>
    </section>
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
    <button type="button" className={iconButton} aria-label="Condividi" disabled={sharing} aria-busy={sharing} onClick={(e) => onShare(e.currentTarget)}>
      {sharing ? <Spinner size={16} /> : <Share size={17} strokeWidth={2} aria-hidden="true" />}
    </button>
  );
}

/** Le righe di Dettagli e di Impostazioni usate: nome a sinistra, valore a destra */
function DetailRows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className={css({ m: 0, display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "5px 14px", fontSize: "13px" })}>
      {rows.map(([dt, dd]) => (
        <div key={dt} className={css({ display: "contents" })}>
          <dt className={css({ color: "muted" })}>{dt}</dt>
          <dd data-selectable className={css({ m: 0, fontWeight: "medium", truncate: true })} title={dd}>
            {dd}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Il campo del nome, sotto il titolo: il nome senza estensione. Salva o Invio
 * lo mandano a rename_document se è valido; Esc o Annulla chiudono senza
 * mandarlo. L'errore, del campo o di Rust, resta sotto il campo.
 */
function RenameForm({ entry, archive, onClose }: { entry: ArchiveEntry; archive: ArchiveState; onClose: () => void }) {
  const id = useId();
  const [value, setValue] = useState(entry.name);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Il campo si apre con il nome già scelto: si scrive subito quello nuovo
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Un secondo Invio mentre salva non parte due volte
    if (saving) return;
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

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className={css({ display: "flex", flexDirection: "column", gap: "6px" })}>
      <label htmlFor={id} className={css({ fontSize: "13px", color: "muted" })}>
        Nome
      </label>
      <input
        ref={input}
        id={id}
        type="text"
        className={field}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !saving) {
            e.preventDefault();
            onClose();
          }
        }}
        readOnly={saving}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-errore` : undefined}
      />
      {error && (
        <p id={`${id}-errore`} role="alert" data-selectable className={css({ m: 0, fontSize: "13px", color: "error", lineHeight: 1.45 })}>
          {error}
        </p>
      )}
      <div className={css({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", mt: "2px" })}>
        <button type="submit" className={buttonPrimary} disabled={saving}>
          {saving && <Spinner />}
          Salva
        </button>
        <button type="button" className={buttonSoft} disabled={saving} onClick={onClose}>
          Annulla
        </button>
      </div>
    </form>
  );
}

/** Il pannello senza un documento scelto: stessa larghezza, la lista non si muove */
function Invite() {
  return (
    <section aria-label="Documento scelto" className={css(panelRaw, { alignItems: "center", justifyContent: "center", textAlign: "center" })}>
      <span className={iconTile}>
        <MousePointerClick size={20} strokeWidth={2} aria-hidden="true" />
      </span>
      <strong className={css({ fontSize: "15px", fontWeight: "semibold" })}>Scegli un documento</strong>
      <span className={css({ fontSize: "13px", color: "muted", lineHeight: 1.45 })}>Qui vedi la sua anteprima, i dettagli e i comandi per aprirlo.</span>
    </section>
  );
}

/** Al posto della griglia: archivio vuoto, nessuna stampa, nessun nome trovato */
function Notice({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div
      className={css({
        bg: "card",
        borderRadius: "16px",
        p: "24px",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: "10px",
      })}
    >
      <PageGlyph color={false} height={56} />
      <strong className={css({ fontSize: "17px", fontWeight: "semibold" })}>{title}</strong>
      <span className={css({ fontSize: "14px", color: "muted" })}>{text}</span>
      {action && <div className={css({ mt: "4px" })}>{action}</div>}
    </div>
  );
}

/** Il foglio disegnato con le sue righe (.thumb e .lines del design), alto `height` px */
function PageGlyph({ color, height, children }: { color: boolean; height: number; children?: ReactNode }) {
  // Margini del foglio in proporzione (10% in alto, 11% ai lati), e quante righe ci stanno
  const padY = Math.round(height * 0.1);
  const padX = Math.round(((height * 210) / 297) * 0.11);
  const lines = Math.max(2, Math.floor((height - 2 * padY - 6) / 8));
  return (
    <span
      aria-hidden="true"
      className={css({
        position: "relative",
        display: "block",
        flex: "none",
        aspectRatio: "210 / 297",
        borderRadius: "4px",
        bg: "paper",
        boxShadow: "paperEdge",
        overflow: "hidden",
      })}
      style={{ height }}
    >
      <span className={css({ display: "flex", flexDirection: "column", gap: "5px" })} style={{ padding: `${padY}px ${padX}px` }}>
        {/* La prima riga è azzurra se la scansione è a colori */}
        <b className={css(glyphBarRaw, { h: "6px", w: "55%", bg: color ? "paper.tint" : "paper.heading" })} />
        {Array.from({ length: lines }, (_, i) => (
          <b key={i} className={css(glyphBarRaw)} style={{ width: `${LINE_WIDTHS[i % LINE_WIDTHS.length]}%` }} />
        ))}
      </span>
      {children}
    </span>
  );
}

const LINE_WIDTHS = [100, 94, 97, 70, 100, 90, 96, 60];
const glyphBarRaw = css.raw({ display: "block", flex: "none", h: "3px", bg: "paper.line", borderRadius: "2px" });

// ——— Stili ———

/**
 * La lista con le misure dell'artboard 08-documenti (538 px) e il pannello a
 * destra: la barra laterale è di 256 px invece dei 232 del design, e nella
 * finestra di 1120 px i 24 px in più li cede il pannello (276 invece di 300).
 * Con la finestra più larga il pannello cresce fino ai 300 px del design
 * prima della lista: 100% è la pagina senza il margine a sinistra, 560 px
 * sono la lista di 538 e lo spazio di 22.
 */
const page = css({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) clamp(276px, calc(100% - 560px), 300px)",
  columnGap: "22px",
  pl: "28px",
  h: "100%",
  minW: 0,
  minH: 0,
  overflow: "hidden",
  bg: "zone",
});

const listRaw = css.raw({
  display: "flex",
  flexDirection: "column",
  gap: "14px",
  minW: 0,
  minH: 0,
  // Sotto la barra del titolo (Shell), con lo spazio della `.body` della tavola cp/documenti
  pt: "26px",
  pb: "18px",
});
const list = css(listRaw);

/** La scelta `Tieni le stampe per…`: come un campo, ma della misura della riga di 13 px */
const keepSelect = css({
  h: "32px",
  border: "1.5px solid",
  borderColor: "fieldBorder",
  borderRadius: "field",
  bg: "card",
  color: "text",
  fontSize: "13px",
  px: "8px",
  _disabled: { opacity: 0.6 },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "1px" },
});

/** Titolo e ricerca: la parte confrontata con l'artboard (e2e/design/T1.spec.ts) */
const bar = css({ display: "flex", alignItems: "center", gap: "10px", minH: "40px", flexShrink: 0 });

const pageTitle = css(titleRaw, { m: 0, fontSize: "30px", lineHeight: "normal" });

const searchField = css({
  ml: "auto",
  boxSizing: "border-box",
  w: "210px",
  minH: "40px",
  display: "flex",
  alignItems: "center",
  gap: "8px",
  px: "12px",
  bg: "card",
  border: "1.5px solid transparent",
  borderRadius: "field",
  color: "muted",
  fontSize: "14px",
  cursor: "text",
  _focusWithin: { outline: "2px solid", outlineColor: "primary", outlineOffset: "1px" },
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
  appearance: "none",
  outline: "none",
  _placeholder: { color: "muted", opacity: 1 },
  _focusVisible: { outline: "none" },
  "&::-webkit-search-decoration": { appearance: "none" },
});

const chip = css({
  minH: "36px",
  px: "13px",
  border: 0,
  borderRadius: "pill",
  bg: "card",
  color: "text",
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "14px",
  fontWeight: "medium",
  whiteSpace: "nowrap",
  transition: "background .15s, color .15s",
  _hover: { bg: "soft" },
  "&[aria-pressed=true]": { bg: "primary", color: "onPrimary", _hover: { bg: "primaryHover" } },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
});

const docCardRaw = css.raw({
  w: "100%",
  border: 0,
  bg: "card",
  color: "text",
  borderRadius: "16px",
  p: "10px",
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  textAlign: "left",
  transition: "box-shadow .15s",
  _hover: { boxShadow: "0 0 0 1px {colors.soft}" },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
});
const docCard = css(docCardRaw);
const docCardOn = css(docCardRaw, { boxShadow: "0 0 0 3px {colors.primary}", _hover: { boxShadow: "0 0 0 3px {colors.primary}" } });

const panelRaw = css.raw({
  bg: "card",
  borderLeftWidth: "1px",
  borderLeftStyle: "solid",
  borderLeftColor: "divider",
  // Sotto la barra del titolo (Shell)
  p: "22px",
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  minW: 0,
  minH: 0,
  overflowY: "auto",
});
const panel = css(panelRaw);

const sectionLabel = css({ fontSize: "11px", fontWeight: "semibold", letterSpacing: "label", textTransform: "uppercase", color: "muted" });

/** "Copia del file salvata.": il riquadro .copy del design, con la spunta del colore del testo */
const copyNote = css({
  m: 0,
  bg: "zone",
  borderRadius: "12px",
  p: "10px 12px",
  fontSize: "12.5px",
  lineHeight: 1.4,
  display: "flex",
  gap: "8px",
});

/** "×2" sulla miniatura di una stampa di più copie (.badge del design) */
const copiesBadge = css({
  position: "absolute",
  top: "8px",
  right: "8px",
  bg: "card",
  color: "primary",
  borderRadius: "pill",
  fontSize: "11px",
  fontWeight: "semibold",
  p: "3px 8px",
  lineHeight: "normal",
});

const iconButtonRaw = css.raw({
  w: "100%",
  h: "touch",
  borderRadius: "12px",
  border: 0,
  bg: "zone",
  color: "primary",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "background .15s, color .15s",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { opacity: 0.6 },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "1px" },
});
const iconButton = css(iconButtonRaw);
const iconButtonDanger = css(iconButtonRaw, { color: "error" });
// Secondo clic su Elimina: stessa misura, colori dell'errore
const iconButtonConfirm = css(iconButtonRaw, { bg: "errorSoft", color: "error", _hover: { _enabled: { bg: "errorSoft" } } });
