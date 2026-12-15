// Schermata Stato: design/Main.dc.html (vista Stato), Mac-Errore.dc.html e
// Mac-NonTrovata.dc.html.
import { useEffect, useId, useRef } from "react";
import {
  CircleAlert,
  DoorOpen,
  Droplet,
  ExternalLink,
  FileWarning,
  Info,
  Printer,
  RotateCw,
  ScanLine,
  StickyNote,
  type LucideIcon,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { token } from "../../styled-system/tokens";
import { css, cx } from "../../styled-system/css";
import type { Endpoint, PrinterStatus } from "../api";
import { ManualAddress } from "../components/ManualAddress";
import { MovedCard } from "../components/MovedCard";
import { PrinterZone, type Nav } from "../components/PrinterZone";
import { blockingAlerts, describe, formatContact, type Alert, type AlertIcon } from "../lib/describe";
import type { SavedPrinter } from "../lib/storage";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { webPanelUrl } from "../lib/webPanel";
import {
  accent,
  buttonPrimary,
  buttonSoft,
  card,
  cardRaw,
  h2,
  iconTile,
  label,
  Layout,
  mainRaw,
  sectionMain,
  sectionTitle,
  Spinner,
  title,
} from "../ui";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  /** Assente durante la stampa: la stampante non si cambia a metà */
  onSearch?: () => void;
  onManual: (target: Endpoint, status: PrinterStatus) => void;
  nav?: Nav;
}

/** "fra 15 secondi", "fra un minuto", "fra 4 minuti": l'attesa prima del prossimo tentativo */
function retryIn(ms: number): string {
  if (ms < 60_000) return `fra ${Math.max(1, Math.ceil(ms / 1000))} secondi`;
  const minutes = Math.ceil(ms / 60_000);
  return minutes === 1 ? "fra un minuto" : `fra ${minutes} minuti`;
}

export function StatusScreen({ printer, state, onSearch, onManual, nav }: Props) {
  const caption = `${printer.label} · ${printer.target.host}`;
  const onPrint = nav?.available.includes("stampa") ? () => nav.go("stampa") : undefined;
  const onScan = nav?.available.includes("scansione") ? () => nav.go("scansione") : undefined;
  const { status, lastGood, error } = state;
  // Prima lettura in corso: si disegna subito l'ultimo stato salvato, con la
  // sua stessa disposizione, così all'arrivo della risposta niente si sposta.
  const firstRead = !status && !error;
  const shown = status ?? (firstRead ? lastGood : null);

  // Il passaggio da una disposizione all'altra si anima solo dopo la prima
  // lettura: all'avvio la schermata deve stare ferma.
  const settled = useRef(false);
  useEffect(() => {
    if (!firstRead) settled.current = true;
  }, [firstRead]);
  const animate = settled.current;

  // Prima lettura in corso e nessuno stato salvato
  if (firstRead && !shown) {
    return (
      <Layout wide animate={animate}>
        <PrinterZone
          variant="wide"
          caption={caption}
          word="Un attimo."
          detail="Leggo lo stato della stampante."
          onChangePrinter={onSearch}
          nav={nav}
        />
        <main className={css(mainRaw)}>
          <Welcome onPrint={onPrint} onScan={onScan} />
        </main>
      </Layout>
    );
  }

  // Non risponde
  if (!shown) {
    const old = lastGood ? describe(lastGood) : null;
    // Accesa (lo scanner risponde), ma la stampa no: non serve cercarla
    const stalled = error?.kind === "stalled";
    const retry = (
      <button type="button" className={buttonPrimary} onClick={state.refresh} disabled={state.refreshing}>
        {state.refreshing ? <Spinner /> : <RotateCw size={16} strokeWidth={2} aria-hidden="true" />}
        Riprova
      </button>
    );
    return (
      <Layout animate={animate}>
        <PrinterZone
          variant="compact"
          caption={printer.label}
          word={stalled ? "Non stampa." : "Non risponde."}
          detail={
            lastGood
              ? `Ultimo contatto ${formatContact(lastGood.checkedAt)}. I livelli qui sotto sono di quel momento.`
              : "Non sono riuscito a leggere lo stato della stampante."
          }
          inks={old?.inks}
          stale
          onChangePrinter={onSearch}
          nav={nav}
        />
        {stalled ? (
          <main className={sectionMain}>
            <h2 className={sectionTitle}>
              La stampa si è <span className={accent}>bloccata</span>
            </h2>
            <section className={card} role="alert" aria-label="La stampa si è bloccata">
              <p className={css({ m: 0, fontSize: "15px", lineHeight: 1.45 })}>
                La stampante è accesa, ma non risponde quando le chiedo di stampare.
              </p>
              <ol className={css({ m: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "14px" })}>
                <Step
                  n={1}
                  title="Aspetta qualche minuto."
                  text="Spesso si sblocca da sola. Riprovo io ogni tanto, senza insistere: troppe richieste la tengono bloccata."
                />
                <Step n={2} title="Lo scanner funziona." text="Intanto puoi scansionare." />
                <Step
                  n={3}
                  title="Se resta bloccata,"
                  text="spegnila con il suo tasto di accensione e riaccendila dopo qualche secondo. Non serve staccare il cavo."
                />
              </ol>
              <div className={css({ display: "flex", gap: "10px", pt: "4px", flexWrap: "wrap" })}>
                {retry}
                {onScan && (
                  <button type="button" className={buttonSoft} onClick={onScan}>
                    <ScanLine size={16} strokeWidth={2} aria-hidden="true" />
                    Scansiona
                  </button>
                )}
              </div>
              <p data-selectable className={css({ m: 0, fontSize: "12px", color: "muted" })}>
                Dettaglio tecnico: {error.message}.
              </p>
            </section>
          </main>
        ) : (
          <main className={sectionMain}>
            <h2 className={sectionTitle}>
              Proviamo a <span className={accent}>ritrovarla</span>
            </h2>
            <MovedCard state={state} />
            <section className={card} role="alert">
              <ol className={css({ m: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "14px" })}>
                <Step n={1} title="È accesa?" text="Il pulsante di accensione deve essere illuminato." />
                <Step n={2} title="È sul Wi‑Fi?" text="La spia Wi‑Fi della stampante deve essere fissa, non lampeggiante." />
                <Step n={3} title="Stessa rete?" text="Il Mac deve usare la stessa rete Wi‑Fi della stampante." />
              </ol>
              <div className={css({ display: "flex", gap: "10px", pt: "4px", flexWrap: "wrap" })}>
                {retry}
                {onSearch && (
                  <button type="button" className={buttonSoft} onClick={onSearch}>
                    Cerca di nuovo in rete
                  </button>
                )}
              </div>
              {error && (
                <p data-selectable className={css({ m: 0, fontSize: "12px", color: "muted" })}>
                  Dettaglio tecnico: {error.message}.
                  {error.retryInMs === undefined ? " Riprovo da solo ogni 10 secondi." : ` Riprovo da solo ${retryIn(error.retryInMs)}.`}
                </p>
              )}
            </section>
            <ManualAddress title="Inserisci IP a mano" primary hint disabled={nav?.locked} onConnected={onManual} />
          </main>
        )}
      </Layout>
    );
  }

  const d = describe(shown);
  const blocking = blockingAlerts(d);
  const details = <DetailsCard printer={printer} status={shown} state={state} />;
  // Finché la prima lettura non risponde, la parola grande lo dice
  const word = firstRead ? "Un attimo." : d.word;
  const detail = firstRead ? "Leggo lo stato della stampante." : d.detail;
  // L'etichetta "Ferma" segue la disposizione salvata, come l'avviso accanto:
  // se comparisse solo dopo la lettura, spingerebbe giù il testo
  const stopped = d.stopped;

  // Un avviso che chiede di fare qualcosa: zona stretta e avviso accanto
  if (blocking.length > 0) {
    const [main, ...rest] = blocking;
    const others = [...rest, ...d.alerts.filter((a) => a.id === "low-ink")];
    const [first, highlighted] = main.heading ?? ["Controlla", "la stampante"];
    return (
      <Layout animate={animate}>
        <PrinterZone
          variant="compact"
          caption={printer.label}
          word={word}
          detail={detail}
          stopped={stopped}
          powerSave={shown.powerSave}
          inks={d.inks}
          onChangePrinter={onSearch}
          nav={nav}
        />
        <main className={sectionMain}>
          <h2 className={sectionTitle}>
            {first} <span className={accent}>{highlighted}</span>
          </h2>
          <div className={css({ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "18px", alignItems: "start" })}>
            <section
              className={card}
              role="alert"
              style={main.stops ? { boxShadow: "inset 0 0 0 2px var(--colors-error)" } : undefined}
            >
              <AlertRow alert={main} large />
              <div className={css({ display: "flex", gap: "10px", pt: "4px" })}>
                <button type="button" className={buttonPrimary} onClick={state.refresh} disabled={state.refreshing}>
                  {state.refreshing && <Spinner />}
                  Fatto, controlla
                </button>
              </div>
            </section>
            {details}
          </div>
          {others.length > 0 && <AlertList alerts={others} />}
        </main>
      </Layout>
    );
  }

  // Tutto a posto (al massimo l'inchiostro basso)
  const lowInk = d.alerts.filter((a) => a.id === "low-ink");
  return (
    <Layout wide animate={animate}>
      <PrinterZone
        variant="wide"
        caption={caption}
        word={word}
        detail={detail}
        stopped={stopped}
        powerSave={shown.powerSave}
        inks={d.inks}
        onChangePrinter={onSearch}
        nav={nav}
      />
      <main className={css(mainRaw, { gap: "0" })}>
        <Welcome onPrint={onPrint} onScan={onScan} />
        {lowInk.length > 0 && (
          <div className={css({ mt: "18px" })}>
            <AlertList alerts={lowInk} />
          </div>
        )}
        <div className={css({ mt: "18px" })}>{details}</div>
      </main>
    </Layout>
  );
}

/** "Cosa stampiamo oggi?" con le due tessere: portano a Stampa e a Scansione. */
function Welcome({ onPrint, onScan }: { onPrint?: () => void; onScan?: () => void }) {
  return (
    <>
      <h2 className={h2}>
        Cosa stampiamo <span className={accent}>oggi?</span>
      </h2>
      <div className={css({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px", mt: "24px" })}>
        <Tile icon={Printer} title="Stampa un file" text="PDF o foto, oppure trascinalo qui" primary onClick={onPrint} />
        <Tile icon={ScanLine} title="Scansiona" text="Dal vetro o dall’alimentatore" onClick={onScan} />
      </div>
    </>
  );
}

function Tile({
  icon: Icon,
  title: t,
  text,
  primary,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  primary?: boolean;
  /** Senza: la tessera arriva in una prossima versione */
  onClick?: () => void;
}) {
  const soon = !onClick;
  const soonId = useId();
  return (
    <button
      type="button"
      disabled={soon}
      onClick={onClick}
      aria-describedby={soon ? soonId : undefined}
      className={css({
        border: 0,
        borderRadius: "tile",
        p: "22px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        alignItems: "flex-start",
        textAlign: "left",
        minH: "150px",
        bg: primary ? "primary" : "card",
        color: primary ? "onPrimary" : "text",
        position: "relative",
        transition: "transform .2s, box-shadow .2s",
        _enabled: { _hover: { transform: "translateY(-2px)", boxShadow: "tileHover" } },
        _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
      })}
      style={{ opacity: soon ? 0.55 : 1 }}
    >
      <i
        className={css({ w: "46px", h: "46px", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" })}
        style={{ background: token.var(primary ? "colors.onPrimary.tint" : "colors.zone"), color: primary ? token.var("colors.onPrimary") : undefined }}
      >
        <Icon size={22} strokeWidth={2} aria-hidden="true" />
      </i>
      <span>
        <strong className={css({ display: "block", fontSize: "22px", fontWeight: "semibold" })}>{t}</strong>
        <span className={css({ fontSize: "14px" })} style={{ color: token.var(primary ? "colors.onPrimary.muted" : "colors.muted") }}>
          {text}
        </span>
      </span>
      {soon && (
      <span
        id={soonId}
        className={css({
          position: "absolute",
          top: "18px",
          right: "18px",
          fontSize: "12px",
          fontWeight: "semibold",
          borderRadius: "pill",
          px: "10px",
          py: "4px",
        })}
        style={{ background: token.var(primary ? "colors.onPrimary.badge" : "colors.zone") }}
      >
        Prossimamente
      </span>
      )}
    </button>
  );
}

const ALERT_ICONS: Record<AlertIcon, LucideIcon> = {
  paper: StickyNote,
  jam: FileWarning,
  door: DoorOpen,
  cartridge: CircleAlert,
  ink: Droplet,
  info: Info,
};

export function AlertRow({ alert, large }: { alert: Alert; large?: boolean }) {
  const Icon = ALERT_ICONS[alert.icon];
  return (
    <div className={css({ display: "flex", gap: "12px", alignItems: "flex-start" })}>
      <span
        className={iconTile}
        style={
          large
            ? alert.stops
              ? { background: "var(--colors-error-soft)", color: "var(--colors-error)" }
              : undefined
            : { width: 34, height: 34, borderRadius: 10 }
        }
      >
        <Icon size={large ? 20 : 17} strokeWidth={2} aria-hidden="true" />
      </span>
      <div className={css({ display: "flex", flexDirection: "column", gap: large ? "4px" : "2px" })}>
        <strong className={css({ fontWeight: "semibold" })} style={{ fontSize: large ? 19 : 15 }}>
          {alert.title}
        </strong>
        <span className={css({ color: "muted", lineHeight: 1.45 })} style={{ fontSize: large ? 15 : 13 }}>
          {alert.action}
        </span>
      </div>
    </div>
  );
}

function AlertList({ alerts }: { alerts: Alert[] }) {
  return (
    <section className={css(cardRaw, { gap: 0, py: "8px" })} aria-label="Avvisi">
      <ul className={css({ m: 0, p: 0, listStyle: "none" })}>
        {alerts.map((a) => (
          <li
            key={a.id}
            className={css({ py: "12px", borderTop: "1px solid token(colors.divider)", _first: { borderTop: 0 } })}
          >
            <AlertRow alert={a} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Step({ n, title: t, text }: { n: number; title: string; text: string }) {
  return (
    <li className={css({ display: "flex", gap: "12px", alignItems: "flex-start" })}>
      <span
        className={cx(
          title,
          css({
            w: "28px",
            h: "28px",
            borderRadius: "50%",
            bg: "zone",
            color: "primary",
            fontSize: "14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }),
        )}
      >
        {n}
      </span>
      <span className={css({ fontSize: "15px", lineHeight: 1.45, pt: "3px" })}>
        <strong className={css({ fontWeight: "semibold" })}>{t}</strong>{" "}
        <span className={css({ color: "muted" })}>{text}</span>
      </span>
    </li>
  );
}

/** Dati per confrontare l'app con il pannello web della stampante. */
function DetailsCard({ printer, status, state }: { printer: SavedPrinter; status: PrinterStatus; state: PrinterStatusState }) {
  const time = new Date(status.checkedAt).toLocaleTimeString("it-IT");
  const webPanel = webPanelUrl(printer.target.host);
  const rows: [string, string][] = [
    ["Modello", status.model ?? printer.label],
    ["Indirizzo", printer.target.host],
    ["Carta", status.defaultMedia ?? "—"],
    ["Stato IPP", [status.state, ...status.reasons.map((r) => r.keyword + (r.severity ? `-${r.severity}` : ""))].join(" · ")],
  ];
  return (
    <section className={card} aria-label="Dettagli">
      <div className={css({ display: "flex", justifyContent: "space-between", alignItems: "center" })}>
        <h3 className={label}>Dettagli</h3>
        {/* Larghezza fissa e testo a sinistra: le cifre dell'ora e la rotellina non spostano niente */}
        <span aria-live="polite" className={css({ display: "inline-flex", alignItems: "center", gap: "6px", minW: "170px", fontSize: "13px", color: "muted" })}>
          Aggiornato alle {time}
          {state.refreshing && <Spinner size={13} />}
        </span>
      </div>
      <dl data-selectable className={css({ m: 0, display: "grid", gridTemplateColumns: "auto 1fr", columnGap: "16px", rowGap: "8px", fontSize: "14px" })}>
        {rows.map(([k, v]) => (
          <div key={k} className={css({ display: "contents" })}>
            <dt className={css({ color: "muted" })}>{k}</dt>
            <dd className={css({ m: 0, overflowWrap: "anywhere" })}>{v}</dd>
          </div>
        ))}
      </dl>
      <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
        <button type="button" className={buttonSoft} onClick={state.refresh} disabled={state.refreshing}>
          <RotateCw size={16} strokeWidth={2} aria-hidden="true" />
          Aggiorna ora
        </button>
        {webPanel && (
          <button type="button" className={buttonSoft} onClick={() => void openUrl(webPanel)}>
            <ExternalLink size={16} strokeWidth={2} aria-hidden="true" />
            Pannello web
          </button>
        )}
      </div>
    </section>
  );
}
