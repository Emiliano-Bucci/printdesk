// Il pannello Stampa dell'editor (design/proposte-ux/b2-editor-stampa.html):
// copie, colore e carta; «Altre opzioni» chiuse; il riepilogo dei fogli e un
// pulsante che dice cosa fa. Sopra, nel pannello dell'editor, la riga delle
// schede (PanelTabs): Stampa, Salva (SavePanel) e Condividi, che arriva più avanti.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Minus, Plus, Printer } from "lucide-react";
import { css } from "../../../../styled-system/css";
import { token } from "../../../../styled-system/tokens";
import { Segmented } from "../../../components/Segmented";
import { chosenPages } from "../../../lib/pageRange";
import {
  MAX_COPIES,
  mediaShort,
  sheetSummary,
  type PrintChoices,
  type PrintSettings,
} from "../../../lib/printOptions";
import type { DuplexSetup } from "../../../lib/storage";
import type { CapabilitiesState } from "../../../lib/useCapabilities";
import type { PrintDraft } from "../../../lib/usePrintDraft";
import type { PrintSettingsState } from "../../../lib/usePrintSettings";
import { plural } from "../../../lib/words";
import { buttonPrimaryRaw, field, label, Spinner, title } from "../../../ui";
import { MoreOptions } from "./MoreOptions";

/** "Stampa 2 pagine", "Stampa 3 pagine × 2" con le copie, o il primo giro del fronte e retro */
export function printLabel(pages: number | null, twoSided: boolean, copies = 1): string {
  if (twoSided) return "Stampa i fronti (1° giro)";
  if (!pages) return "Stampa";
  return `Stampa ${plural(pages, "pagina", "pagine")}${copies > 1 ? ` × ${copies}` : ""}`;
}

/** Le schede del pannello dell'editor: cosa fare col documento */
export const TABS = ["Stampa", "Salva", "Condividi"] as const;
export type EditorTab = (typeof TABS)[number];
/** Le schede che si possono già scegliere: Condividi arriva più avanti */
const READY_TABS: readonly EditorTab[] = ["Stampa", "Salva"];

/** Gli id di una scheda e del suo contenuto, per legarli (aria-controls, aria-labelledby) */
export const tabId = (name: EditorTab) => `scheda-${name.toLowerCase()}`;
export const tabPanelId = (name: EditorTab) => `pannello-${name.toLowerCase()}`;

/** Le frecce passano da una scheda all'altra (anche a quelle che arrivano più avanti, per sentirle) */
function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const at = tabs.indexOf(document.activeElement as HTMLElement);
  const to =
    e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
  if (to === null || at < 0) return;
  e.preventDefault();
  tabs[(to + tabs.length) % tabs.length].focus();
}

/** La riga delle schede, una sola in cima al pannello: con la scheda scelta cambia solo il suo contenuto */
export function PanelTabs({ current, onChange }: { current: EditorTab; onChange: (tab: EditorTab) => void }) {
  return (
    <div
      role="tablist"
      aria-label="Cosa fare col documento"
      onKeyDown={onTabKey}
      className={css({ display: "flex", gap: "4px", px: "16px", pt: "12px", borderBottom: "1px solid {colors.divider}" })}
    >
      {TABS.map((name) =>
        READY_TABS.includes(name) ? (
          <button
            key={name}
            type="button"
            role="tab"
            id={tabId(name)}
            aria-selected={name === current}
            aria-controls={tabPanelId(name)}
            tabIndex={name === current ? 0 : -1}
            className={name === current ? tabOn : tab}
            onClick={() => onChange(name)}
          >
            {name}
          </button>
        ) : (
          // aria-disabled, non disabled: la scheda resta raggiungibile con le frecce e dice che arriva più avanti
          <button key={name} type="button" role="tab" aria-selected={false} aria-disabled tabIndex={-1} title="Arriva più avanti" className={tab}>
            {name}
          </button>
        ),
      )}
    </div>
  );
}

export function PrintPanel({
  caps,
  print,
  borderlessLoading,
  draft,
  printerDown,
  printerBusy,
  notice,
  blocked,
  duplex,
  onPrint,
  onTestSheet,
  auto,
  hidden = false,
}: {
  caps: CapabilitiesState;
  print: PrintSettingsState;
  borderlessLoading: boolean;
  draft: PrintDraft;
  printerDown: boolean;
  /** La stampante sta già stampando (un altro computer): si può stampare lo stesso */
  printerBusy: boolean;
  /** Un avviso in cima (la stampante ha cambiato indirizzo) */
  notice?: ReactNode;
  /** Perché ora non si stampa, anche con tutto pronto: una scansione in corso */
  blocked?: string;
  duplex: DuplexSetup;
  /** `order`: le pagine da stampare, in ordine */
  onPrint: (settings: PrintSettings, choices: PrintChoices, order: number[]) => void;
  onTestSheet: (choices: PrintChoices, color: boolean) => void;
  /** Ristampa così: la stampa parte da sola appena si sa se si può (`ok`:
   *  la stampa riaperta torna tutta). `done` la toglie, partita o no */
  auto?: { ok: boolean; done: () => void };
  /** Un'altra scheda è scelta: il pannello resta montato, nascosto, e tiene il suo stato */
  hidden?: boolean;
}) {
  const { settings, choices, change, problem } = print;
  const [more, setMore] = useState(false);
  // Riaprendo copie, colore e carta la riga che le apriva sparisce: il focus va al primo campo
  const base = useRef<HTMLDivElement>(null);
  const focusBase = useRef(false);
  useEffect(() => {
    if (more || !focusBase.current) return;
    focusBase.current = false;
    base.current?.querySelector<HTMLElement>("button:not(:disabled), select:not(:disabled), input:not(:disabled)")?.focus();
  }, [more]);

  const order = draft.list ? chosenPages(draft.list) : null;
  const single = order?.length === 1;
  const twoSided = !!settings?.duplex && !single;

  // Il primo motivo per non stampare, a parole; senza motivi si può stampare
  let hint: ReactNode = null;
  let hintError = false;
  let ready = false;
  if (draft.error) {
    hint = draft.error;
    hintError = true;
  } else if (blocked) {
    hint = blocked;
  } else if (!choices && caps.error) {
    hint = (
      <>
        Non riesco a leggere cosa sa fare la stampante.
        <button type="button" onClick={caps.retry} disabled={caps.loading} className={linkButton}>
          Riprova
        </button>
      </>
    );
    hintError = true;
  } else if (!choices || !settings) {
    hint = (
      <>
        <Spinner size={13} /> Leggo cosa sa fare la stampante…
      </>
    );
  } else if (settings.borderless && print.wantsBorderless && borderlessLoading) {
    // Senza bordi scelto: finché la risposta non arriva, la stampa uscirebbe coi bordi
    hint = (
      <>
        <Spinner size={13} /> Chiedo alla stampante se stampa senza bordi…
      </>
    );
  } else if (problem) {
    hint = problem;
    hintError = true;
  } else if (printerDown) {
    hint = "La stampante non risponde: controlla che sia accesa e sul Wi‑Fi.";
    hintError = true;
  } else if (draft.counting || !order) {
    hint = (
      <>
        <Spinner size={13} /> Conto le pagine…
      </>
    );
  } else if (draft.rangeError) {
    hint = draft.rangeError;
    hintError = true;
  } else {
    hint = printerBusy ? "La stampante sta finendo un altro lavoro: la tua stampa partirà dopo." : null;
    ready = true;
  }
  const sheets = settings && choices && order?.length ? sheetSummary(settings, choices, order) : null;

  // Si aspetta ancora di sapere se si può stampare: le capacità, le carte
  // senza bordi se servono, le pagine. Poi Ristampa così decide una volta
  // sola: stampa, o lascia l'editor fermo con il motivo
  const settling =
    !draft.error && !blocked && (draft.counting || !order || (!choices && !caps.error) || print.borderlessPending);
  const autoRef = useRef(auto);
  autoRef.current = auto;
  useEffect(() => {
    const a = autoRef.current;
    if (!a || settling) return;
    a.done();
    if (a.ok && ready && settings && choices && order) onPrint(settings, choices, order);
  });

  const baseLine = settings
    ? [
        plural(settings.copies, "copia", "copie"),
        settings.color ? "a colori" : "in bianco e nero",
        [print.media && mediaShort(print.media), choices?.mediaTypes.find((t) => t.value === settings.mediaType)?.label.toLowerCase()]
          .filter(Boolean)
          .join(" "),
      ].join(" · ")
    : "…";
  const moreLine = settings
    ? [
        `Qualità ${choices?.qualities.find((q) => q.value === settings.quality)?.label.toLowerCase() ?? ""}`.trim(),
        twoSided ? "fronte e retro" : "fronte",
        print.borderless ? "senza bordi" : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <div hidden={hidden} className={body}>
      <div
        role="tabpanel"
        id={tabPanelId("Stampa")}
        aria-labelledby={tabId("Stampa")}
        className={css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "18px", p: "20px" })}
      >
        {notice}
        {more ? (
          <button
            type="button"
            className={foldRow}
            aria-expanded={false}
            onClick={() => {
              focusBase.current = true;
              setMore(false);
            }}
          >
            <span className={css({ display: "flex", flexDirection: "column", gap: "2px", minW: 0 })}>
              <span className={label}>Copie, colore e carta</span>
              <span className={foldText}>{baseLine || "\u00a0"}</span>
            </span>
            <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : (
          <div ref={base} className={css({ display: "flex", flexDirection: "column", gap: "18px" })}>
            <div className={css({ display: "flex", alignItems: "center", justifyContent: "space-between" })}>
              <span className={label}>Copie</span>
              <div className={css({ display: "flex", alignItems: "center", gap: "12px" })}>
                <button
                  type="button"
                  className={roundButton}
                  aria-label="Una copia in meno"
                  disabled={!settings || settings.copies <= 1}
                  onClick={() => settings && change({ copies: settings.copies - 1 })}
                >
                  <Minus size={18} strokeWidth={2.5} aria-hidden="true" />
                </button>
                <strong
                  className={title}
                  aria-live="polite"
                  style={{ fontSize: 22, minWidth: 30, textAlign: "center", fontVariantNumeric: "tabular-nums" }}
                >
                  {settings?.copies ?? 1}
                </strong>
                <button
                  type="button"
                  className={roundButton}
                  aria-label="Una copia in più"
                  disabled={!settings || settings.copies >= MAX_COPIES}
                  onClick={() => settings && change({ copies: settings.copies + 1 })}
                >
                  <Plus size={18} strokeWidth={2.5} aria-hidden="true" />
                </button>
              </div>
            </div>
            <Segmented
              label="Colore"
              value={settings ? (settings.color ? "color" : "mono") : ""}
              disabled={!choices}
              options={[
                { value: "color", label: "A colori", disabled: !choices?.color },
                { value: "mono", label: "Bianco e nero", disabled: !choices?.monochrome },
              ]}
              onChange={(v) => change({ color: v === "color" })}
            />
            <div className={css({ display: "flex", flexDirection: "column", gap: "8px" })}>
              <span className={label}>Carta</span>
              <div className={css({ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px" })}>
                <label className={fieldLabel}>
                  Formato
                  <select className={field} value={settings?.media ?? ""} disabled={!choices} onChange={(e) => change({ media: e.target.value })}>
                    {!choices && <option value="">…</option>}
                    {choices?.media.map((m) => (
                      <option key={m.keyword} value={m.keyword}>
                        {m.label}
                      </option>
                    ))}
                    {choices && choices.otherMedia.length > 0 && (
                      <optgroup label="Altri formati">
                        {choices.otherMedia.map((m) => (
                          <option key={m.keyword} value={m.keyword}>
                            {m.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
                <label className={fieldLabel}>
                  Tipo
                  <select
                    className={field}
                    value={settings?.mediaType ?? ""}
                    disabled={!choices}
                    onChange={(e) => change({ mediaType: e.target.value })}
                  >
                    {!choices && <option value="">…</option>}
                    {choices?.mediaTypes.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </div>
        )}

        <button type="button" className={foldRow} aria-expanded={more} aria-controls={more ? "more-options" : undefined} onClick={() => setMore(!more)}>
          <span className={css({ display: "flex", flexDirection: "column", gap: "2px", minW: 0 })}>
            <span className={css({ fontSize: "15px", fontWeight: "semibold", color: "text" })}>Altre opzioni</span>
            {/* La riga c'è anche vuota (le scelte non ancora lette): niente si sposta quando arrivano */}
            {!more && <span className={foldText}>{moreLine || "\u00a0"}</span>}
          </span>
          {more ? <ChevronDown size={18} strokeWidth={2} aria-hidden="true" /> : <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />}
        </button>
        {more && (
          <div id="more-options">
            <MoreOptions
              draft={draft}
              print={print}
              borderlessLoading={borderlessLoading}
              single={single}
              duplex={duplex}
              testSheetOff={blocked ?? (printerDown ? "La stampante non risponde" : problem)}
              onTestSheet={onTestSheet}
            />
          </div>
        )}
      </div>

      <div className={css({ display: "flex", flexDirection: "column", gap: "12px", p: "20px", borderTop: "1px solid {colors.divider}" })}>
        {/* Sempre presente, per non spostare il pulsante: il riepilogo o il motivo per non stampare */}
        <div
          aria-live="polite"
          className={css({ minH: "64px", bg: "zone", borderRadius: "12px", px: "14px", py: "10px", fontSize: "13px", lineHeight: 1.4, display: "flex", flexDirection: "column", justifyContent: "center", gap: "4px" })}
        >
          {sheets && ready && (
            <span>
              {sheets.head}
              {sheets.copies && ` ${sheets.copies}`}
            </span>
          )}
          {hint && (
            <span className={css({ display: "flex", alignItems: "center", gap: "8px" })} style={{ color: token.var(hintError ? "colors.error" : "colors.muted") }}>
              {hint}
            </span>
          )}
        </div>
        <button
          type="button"
          className={printButton}
          disabled={!ready}
          title={blocked}
          onClick={() => settings && choices && order && onPrint(settings, choices, order)}
        >
          <Printer size={18} strokeWidth={2} aria-hidden="true" />
          {printLabel(order?.length ?? null, twoSided, settings?.copies)}
        </button>
      </div>
    </div>
  );
}

// Più alto degli altri pulsanti: è quello che si cerca con gli occhi
const printButton = css(buttonPrimaryRaw, { minH: "48px" });

/** Il pannello dell'editor: la riga delle schede e il contenuto della scheda scelta */
export const panel = css({
  display: "flex",
  flexDirection: "column",
  minH: 0,
  bg: "card",
  borderLeft: "1px solid {colors.divider}",
});

// Il contenuto della scheda Stampa e il pulsante; nascosto con un'altra scheda
const body = css({ flex: 1, minH: 0, display: "flex", flexDirection: "column", "&[hidden]": { display: "none" } });

const tabRaw = css.raw({
  border: 0,
  bg: "transparent",
  minH: "touch",
  px: "12px",
  fontSize: "15px",
  fontWeight: "medium",
  color: "muted",
  borderBottom: "2px solid transparent",
  mb: "-1px",
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "-2px" },
});
const tab = css(tabRaw, { "&[aria-disabled=true]": { opacity: 0.5, cursor: "not-allowed" } });
const tabOn = css(tabRaw, { color: "primary", fontWeight: "semibold", borderBottomColor: "primary" });

const foldRow = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  w: "100%",
  minH: "56px",
  px: "14px",
  border: 0,
  borderRadius: "12px",
  bg: "zone",
  color: "primary",
  textAlign: "left",
  _hover: { bg: "soft" },
  _focusVisible: { outline: "2px solid", outlineColor: "primary" },
});

const foldText = css({ fontSize: "13px", color: "muted", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });

const fieldLabel = css({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  fontSize: "13px",
  color: "muted",
  minW: 0,
});

const roundButton = css({
  w: "touch",
  h: "touch",
  flexShrink: 0,
  borderRadius: "50%",
  border: 0,
  bg: "zone",
  color: "primary",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { opacity: 0.45 },
});

const linkButton = css({
  border: 0,
  bg: "transparent",
  p: 0,
  minH: "touch",
  color: "primary",
  fontSize: "13px",
  fontWeight: "semibold",
  textDecoration: "underline",
  textUnderlineOffset: "3px",
});
