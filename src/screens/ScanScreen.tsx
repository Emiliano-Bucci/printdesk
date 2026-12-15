// Schermata Scansione: vista "Scansione" della variante Rail di
// design/Main.dc.html, con le scelte di design/Mobile-Scansione.dc.html.
// Tutto ha un posto fisso: all'avvio e durante la scansione niente si sposta.
import { useEffect, useState } from "react";
import { CircleAlert, ExternalLink, FolderOpen, Info, ScanLine, X } from "lucide-react";
import { css } from "../../styled-system/css";
import { scanPreview, type AdfKind, type ArchiveEntry } from "../api";
import { MovedCard } from "../components/MovedCard";
import type { Nav } from "../components/PrinterZone";
import { Segmented } from "../components/Segmented";
import { SectionLayout } from "../components/SectionZone";
import { entryMeta, feederHint, fileLabel, formatWhen, inputFor, progressText, qualityOptions, supportsColor, withCause } from "../lib/scan";
import type { SavedPrinter } from "../lib/storage";
import { openEntry, revealEntry } from "../lib/useArchive";
import { useFeederStatus } from "../lib/useFeederStatus";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import type { ScannerState } from "../lib/useScanner";
import { buttonPrimary, buttonSoft, cardRaw, label, sectionTitle, Spinner } from "../ui";

interface Props {
  printer: SavedPrinter;
  printerState: PrinterStatusState;
  scanner: ScannerState;
  /** Archivio, dalla più recente; null finché non è letto */
  entries: ArchiveEntry[] | null;
  nav: Nav;
  /** Assente durante una stampa o una scansione: la stampante non si cambia a metà */
  onSearch?: () => void;
  /** Perché ora non si scansiona: una stampa in corso (stampa e scansione
   *  usano la stessa coda della stampante) */
  blocked?: string;
}

export function ScanScreen({ printer, printerState, scanner, entries, nav, onSearch, blocked }: Props) {
  const { caps, settings, phase } = scanner;
  const scanning = phase !== null;

  const { ensureLoaded } = scanner;
  useEffect(() => ensureLoaded(), [ensureLoaded]);

  const platen = inputFor(caps, "platen");
  const input = inputFor(caps, settings.source);
  // Solo qui: fuori dalla schermata non serve sapere se ci sono fogli
  const adf = useFeederStatus(scanner.target, settings.source === "feeder" && !!caps?.adf && !scanning);

  return (
    <SectionLayout printer={printer} state={printerState} phase={phase} nav={nav} onChangePrinter={onSearch}>
      <h2 className={sectionTitle}>Scansione</h2>
      {/* Come in Stampa: il nuovo indirizzo si usa solo dopo un sì, mai a metà scansione */}
      <MovedCard state={printerState} />
      <div
        className={css({
          flex: 1,
          minH: "440px",
          display: "grid",
          gridTemplateColumns: "1.1fr 1fr",
          gap: "18px",
        })}
      >
        <LastScan
          entry={entries?.[0] ?? null}
          loaded={entries !== null}
          scanning={scanning}
          report={scanner.report}
        />

        {/* gap più stretto delle altre schede: con le opzioni da 44 px la colonna sta nella finestra */}
        <section className={css(cardRaw, { gap: "10px" })} aria-label="Impostazioni">
          <Segmented
            label="Da dove"
            value={settings.source}
            onChange={(source) => scanner.change({ source })}
            disabled={scanning}
            options={[
              { value: "platen", label: "Vetro", disabled: !!caps && !platen },
              {
                value: "feeder",
                label: "Alimentatore",
                disabled: !!caps && !caps.adf,
                title: caps && !caps.adf ? "Questa stampante non ha l'alimentatore" : undefined,
              },
            ]}
          />
          <Segmented
            label="Colore"
            value={settings.color}
            onChange={(color) => scanner.change({ color })}
            disabled={scanning}
            options={[
              { value: "color", label: "Colori", disabled: !supportsColor(input, "color") },
              { value: "gray", label: "Grigi", disabled: !supportsColor(input, "gray") },
            ]}
          />
          <Segmented
            label="Qualità"
            value={settings.resolution}
            onChange={(resolution) => scanner.change({ resolution })}
            disabled={scanning}
            options={qualityOptions(input).map((o) => ({ value: o.dpi, label: o.label }))}
          />
          <Segmented
            label="Formato"
            value={scanner.format}
            onChange={scanner.setFormat}
            disabled={scanning}
            options={[
              { value: "pdf", label: "PDF" },
              { value: "jpeg", label: "JPG" },
            ]}
          />
          <span className={css({ flex: 1 })} />
          <StatusLine scanner={scanner} adf={adf} blocked={blocked} />
          <ScanButton scanner={scanner} blocked={blocked} />
        </section>
      </div>
    </SectionLayout>
  );
}

/** Una riga fissa sopra il pulsante: avanzamento, esito o consiglio. */
function StatusLine({ scanner, adf, blocked }: { scanner: ScannerState; adf: AdfKind | null; blocked?: string }) {
  const { phase, message, target, finding, loadError, settings } = scanner;
  let text: string;
  let error = false;
  let busy = false;
  if (phase) {
    text = scanner.cancelling ? "Annullo…" : progressText(phase);
    busy = true;
  } else if (blocked) {
    text = blocked;
  } else if (message) {
    text = message.text;
    error = message.tone === "error";
  } else if (!target && finding) {
    text = "Cerco lo scanner della stampante…";
    busy = true;
  } else if (loadError && !finding) {
    // Anche con un indirizzo ricordato: se non risponde più, va detto
    text = withCause("Non trovo lo scanner", loadError.message);
    error = true;
  } else if (settings.source === "feeder") {
    text = feederHint(adf);
  } else {
    text = "Metti il foglio sul vetro a faccia in giù, contro l'angolo segnato.";
  }
  return (
    <p
      role="status"
      data-selectable
      title={text}
      className={css({
        m: 0,
        minH: "42px",
        display: "flex",
        alignItems: "flex-start",
        gap: "8px",
        fontSize: "14px",
        lineHeight: 1.45,
        color: error ? "error" : "muted",
      })}
    >
      {/* Icona sempre presente, così il testo non si sposta quando compare la rotella */}
      <span aria-hidden="true" className={css({ flexShrink: 0, display: "flex", w: "14px", pt: "3px" })}>
        {busy ? (
          <Spinner size={14} />
        ) : error ? (
          <CircleAlert size={14} strokeWidth={2} />
        ) : (
          <Info size={14} strokeWidth={2} />
        )}
      </span>
      <span className={css({ lineClamp: 2 })}>{text}</span>
    </p>
  );
}

function ScanButton({ scanner, blocked }: { scanner: ScannerState; blocked?: string }) {
  const big = { minHeight: 48, width: "100%" };
  if (scanner.phase) {
    return (
      <button
        type="button"
        className={buttonSoft}
        style={big}
        onClick={scanner.cancel}
        disabled={scanner.cancelling || scanner.phase.step === "saving"}
      >
        <X size={18} strokeWidth={2} aria-hidden="true" />
        Annulla
      </button>
    );
  }
  if (scanner.loadError && !scanner.finding && !blocked) {
    return (
      <button type="button" className={buttonPrimary} style={big} onClick={() => void scanner.reload()}>
        Cerca di nuovo lo scanner
      </button>
    );
  }
  return (
    <button
      type="button"
      className={buttonPrimary}
      style={big}
      onClick={() => void scanner.start()}
      disabled={!scanner.target || !!blocked}
      title={blocked}
    >
      <ScanLine size={18} strokeWidth={2} aria-hidden="true" />
      Scansiona
    </button>
  );
}

/** L'ultima scansione dell'archivio; gli errori di Apri e Finder vanno nella riga di stato. */
function LastScan(props: {
  entry: ArchiveEntry | null;
  /** false finché l'archivio non è letto */
  loaded: boolean;
  scanning: boolean;
  report: (error: string | null) => void;
}) {
  const { entry, loaded, scanning, report } = props;
  const preview = usePreview(entry?.id ?? null);
  const idle = !scanning && !!entry;
  return (
    <section className={css(cardRaw)} aria-label="Ultima scansione">
      <div className={css({ display: "flex", justifyContent: "space-between", alignItems: "center" })}>
        <h3 className={label}>Ultima scansione</h3>
        {/* Riga piena e alta una riga anche vuota: la data compare senza spostare la casella */}
        <span className={css({ flex: 1, textAlign: "right", fontSize: "13px", color: "muted" })}>
          {entry ? formatWhen(entry.createdAt) : " "}
        </span>
      </div>

      <div
        className={css({
          position: "relative",
          flex: 1,
          minH: "200px",
          bg: "soft",
          borderRadius: "16px",
          overflow: "hidden",
        })}
      >
        {scanning ? (
          <PagePlaceholder sweeping />
        ) : preview ? (
          <img
            src={preview}
            alt={`Anteprima di ${entry ? fileLabel(entry) : "scansione"}`}
            className={css({
              position: "absolute",
              inset: "18px",
              w: "calc(100% - 36px)",
              h: "calc(100% - 36px)",
              objectFit: "contain",
              filter: "auto",
              dropShadow: "preview",
            })}
          />
        ) : (
          <PagePlaceholder faded={loaded && !entry} />
        )}
        {loaded && !entry && !scanning && (
          <span
            className={css({
              position: "absolute",
              left: 0,
              right: 0,
              bottom: "14px",
              textAlign: "center",
              fontSize: "13px",
              color: "muted",
            })}
          >
            Qui compare l'ultima scansione.
          </span>
        )}
      </div>

      {/* Nome e dettagli: due righe fisse, anche vuote */}
      <div className={css({ minH: "40px", display: "flex", flexDirection: "column", gap: "2px", minW: 0 })}>
        <strong
          data-selectable
          className={css({ fontSize: "15px", fontWeight: "semibold", truncate: true })}
          title={entry ? fileLabel(entry) : undefined}
        >
          {entry ? fileLabel(entry) : " "}
        </strong>
        <span className={css({ fontSize: "13px", color: "muted", truncate: true })}>{entry ? entryMeta(entry) : " "}</span>
      </div>

      <div className={css({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" })}>
        <button type="button" className={buttonSoft} disabled={!idle} onClick={() => entry && void openEntry(entry.id).then(report)}>
          <ExternalLink size={16} strokeWidth={2} aria-hidden="true" />
          Apri
        </button>
        <button type="button" className={buttonSoft} disabled={!idle} onClick={() => entry && void revealEntry(entry.id).then(report)}>
          <FolderOpen size={16} strokeWidth={2} aria-hidden="true" />
          Mostra nel Finder
        </button>
      </div>
    </section>
  );
}

/** La pagina disegnata del design, al centro del riquadro; con `sweeping`
 *  una riga di luce la percorre mentre lo scanner lavora. */
function PagePlaceholder({ sweeping, faded }: { sweeping?: boolean; faded?: boolean }) {
  const line = (w: string) => <div className={paperLine} style={{ width: w }} />;
  return (
    <div
      aria-hidden="true"
      className={css({ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" })}
    >
      <div
        className={css({
          position: "relative",
          h: "min(300px, 78%)",
          aspectRatio: "220 / 300",
          boxSizing: "border-box",
          bg: "paper",
          borderRadius: "4px",
          boxShadow: "paper",
          p: "8% 10%",
          display: "flex",
          flexDirection: "column",
          gap: "7px",
          overflow: "hidden",
          transition: "opacity .3s",
        })}
        style={{ opacity: faded ? 0.55 : 1 }}
      >
        <div className={css({ h: "10px", w: "55%", bg: "paper.heading", borderRadius: "2px" })} />
        {line("100%")}
        {line("94%")}
        {line("97%")}
        {line("70%")}
        <div style={{ height: 8 }} />
        {line("100%")}
        {line("90%")}
        {line("96%")}
        {line("60%")}
        {sweeping && (
          // La linea scorre con transform sul contenitore alto quanto il foglio:
          // il suo 100% è l'altezza del foglio, e non sposta il layout
          <div
            aria-hidden="true"
            className={css({
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              animation: "scanSweep 2.4s ease-in-out infinite alternate",
              "@media (prefers-reduced-motion: reduce)": { animation: "none", transform: "translateY(50%)" },
            })}
          >
            <div
              className={css({
                h: "3px",
                bg: "primary",
                boxShadow: "scanLight",
              })}
            />
          </div>
        )}
      </div>
    </div>
  );
}

const paperLine = css({ h: "5px", bg: "paper.line", borderRadius: "2px" });

/** Prima pagina dell'archivio come indirizzo blob:, liberato al cambio. */
function usePreview(id: string | null): string | null {
  const [url, setUrl] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    let made: string | null = null;
    scanPreview(id)
      .then((bytes) => {
        if (!alive) return;
        made = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
        setUrl({ id, url: made });
      })
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  return url && url.id === id ? url.url : null;
}
