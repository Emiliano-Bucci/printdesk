// Il pannello Stampa dell'editor (tavole cp/editor.html, cp/editor-foto.html,
// cp/editor-pagine.html): i preset Documento e Foto, le righe Copie, Pagine,
// Colore, Carta, Margini, Qualità e Fronte e retro, e in fondo lo scontrino
// con i fogli, l'inchiostro prima e dopo e il pulsante che dice cosa stampa.
// Sopra, nel pannello dell'editor, la riga delle schede (PanelTabs): Stampa,
// Salva (SavePanel) e Condividi (SharePanel).
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, Image as ImageIcon, Printer, TriangleAlert } from "lucide-react";
import { css } from "../../../../styled-system/css";
import { token } from "../../../../styled-system/tokens";
import { formatRange, chosenPages } from "../../../lib/pageRange";
import { isPdfName } from "../../../lib/pages";
import {
  activePreset,
  findMedia,
  inkEstimate,
  paperShort,
  presetSettings,
  sheetSummary,
  type InkLevels,
  type Preset,
  type PrintChoices,
  type PrintSettings,
} from "../../../lib/printOptions";
import { Segmented, segOnRaw } from "../../../components/Segmented";
import type { DuplexSetup } from "../../../lib/storage";
import type { CapabilitiesState } from "../../../lib/useCapabilities";
import type { PrintDraft } from "../../../lib/usePrintDraft";
import type { PrintSettingsState } from "../../../lib/usePrintSettings";
import { plural } from "../../../lib/words";
import { Unfold } from "../../../components/Reveal";
import { buttonPrimaryRaw, Spinner } from "../../../ui";
import { InlineAction, PagesField, panelBody, panelContent, panelFooter, Row, RowSwitch, summaryRow, summaryRowChanged, summaryValue, rowLabel } from "./MoreOptions";
import { ColorRow, CopiesRow, isChanged, MarginsNews, marginsOf, MarginsRow, PaperRow, printerProblem, QualityRow, Receipt } from "./PrintRows";

/** "Stampa 2 pagine", "Stampa 3 pagine × 2" con le copie, "Stampa la foto", o il primo giro del fronte e retro */
export function printLabel(pages: number | null, twoSided: boolean, copies = 1, photo = false): string {
  if (twoSided) return "Stampa i fronti (1° giro)";
  if (!pages) return "Stampa";
  const times = copies > 1 ? ` × ${copies}` : "";
  return photo ? `Stampa la foto${times}` : `Stampa ${plural(pages, "pagina", "pagine")}${times}`;
}

/** Le schede del pannello dell'editor: cosa fare col documento */
export const TABS = ["Stampa", "Salva", "Condividi"] as const;
export type EditorTab = (typeof TABS)[number];

/** Gli id di una scheda e del suo contenuto, per legarli (aria-controls, aria-labelledby) */
const slug = (name: string) => name.toLowerCase().replace(/ /g, "-");
export const tabId = (name: string) => `scheda-${slug(name)}`;
export const tabPanelId = (name: string) => `pannello-${slug(name)}`;

/** Le frecce passano da una scheda all'altra */
function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const at = tabs.indexOf(document.activeElement as HTMLElement);
  const to =
    e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
  if (to === null || at < 0) return;
  e.preventDefault();
  tabs[(to + tabs.length) % tabs.length].focus();
}

/** La riga delle schede, una sola in cima al pannello (la `.seg` larga delle tavole): con la scheda scelta cambia solo il suo contenuto */
export function PanelTabs<T extends string>({
  label,
  tabs,
  current,
  onChange,
}: {
  label: string;
  tabs: readonly T[];
  current: T;
  onChange: (tab: T) => void;
}) {
  return (
    <div className={css({ px: "18px", pt: "14px" })}>
      <div role="tablist" aria-label={label} onKeyDown={onTabKey} className={tabList}>
        {tabs.map((name) => (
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
        ))}
      </div>
    </div>
  );
}

export const ONE_PHOTO = "Una foto sola: niente scelta di pagine né fronte e retro.";

/**
 * Un documento di una foto sola: un'immagine di una pagina. Non una
 * scansione aperta da Documenti o la fotocopia (hanno il nome dell'archivio,
 * EditorDraft.name): sono fogli, non foto
 */
export const isOnePhoto = (draft: PanelDraft) =>
  !draft.name && draft.files.length === 1 && !isPdfName(draft.files[0].name) && draft.pages === 1;

/** Il documento del pannello: con il nome dell'archivio, se viene da Documenti */
type PanelDraft = PrintDraft & { name?: string | null };

const QUALITY_WORDS: Record<PrintSettings["quality"], string> = { draft: "bozza", normal: "qualità normale", high: "alta qualità" };

export function PrintPanel({
  caps,
  print,
  borderlessLoading,
  draft,
  printerDown,
  printerBusy,
  inks = { black: null, color: null },
  notice,
  warning,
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
  draft: PanelDraft;
  printerDown: boolean;
  /** La stampante sta già stampando (un altro computer): si può stampare lo stesso */
  printerBusy: boolean;
  /** I livelli d'inchiostro letti dalla stampante, per la stima dello scontrino */
  inks?: InkLevels;
  /** Un avviso in cima (la stampante ha cambiato indirizzo) */
  notice?: ReactNode;
  /** L'avviso più importante della stampante, in una riga sopra il pulsante: `stops` rosso, altrimenti ambra */
  warning?: { text: string; stops: boolean } | null;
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
  // Con il campo delle pagine aperto colore, carta e margini stanno in una riga, che si riapre
  const [unfolded, setUnfolded] = useState(false);
  const [paperOpen, setPaperOpen] = useState(false);

  const order = draft.list ? chosenPages(draft.list) : null;
  const photo = isOnePhoto(draft);
  const single = order?.length === 1;
  const twoSided = !!settings?.duplex && !single && !photo;
  // Le pagine tolte dalla colonna scrivono il campo, ma Pagine resta «Tutte»
  // (cp/editor.html). «Scegli» lo sceglie l'utente (resta anche col campo
  // vuoto), o lo tengono un errore nel campo e le pagine riordinate: così
  // «Tutte» si può premere, e le rimette in ordine (lo dice la scheda Salva)
  const reordered = !!draft.list && draft.list.order.some((p, i, all) => i > 0 && all[i - 1] > p);
  const pagesMode = !photo && (draft.picking || reordered || !!draft.rangeError) ? "choose" : "all";
  const folded = pagesMode === "choose" && !unfolded;

  // Il primo motivo per non stampare, a parole; senza motivi si può stampare
  const notReady = printerProblem({ blocked, caps, print, borderlessLoading, printerDown });
  let hint: ReactNode = null;
  let hintError = false;
  let ready = false;
  if (draft.error) {
    // Il motivo e il rimedio sono nella fascia sopra l'anteprima
    hint = null;
  } else if (notReady) {
    hint = notReady.hint;
    hintError = notReady.error;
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
  // Una riga sola sopra il pulsante: il motivo per non stampare, poi quello che
  // ferma la stampante, poi la stampa di un altro, poi l'inchiostro
  const shownWarning = ready && warning && (warning.stops || !hint) ? warning : null;
  if (shownWarning) hint = null;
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

  const choosePreset = (preset: Preset) => {
    if (!choices) return;
    change(presetSettings(preset, choices));
    // Senza margini a zero la foto esce con i margini: la riga Margini lo dice
    if (preset === "photo" && !choices.zeroMargins) print.chooseBorderless();
  };

  // Riaperto il riassunto la sua riga sparisce: il fuoco va al primo controllo che si può usare
  const unfoldedRows = useRef<HTMLDivElement>(null);
  const focusRows = useRef(false);
  useEffect(() => {
    if (!focusRows.current || !unfoldedRows.current) return;
    focusRows.current = false;
    unfoldedRows.current.querySelector<HTMLElement>("button:not(:disabled), select:not(:disabled), input:not(:disabled)")?.focus();
  }, [unfolded]);

  const margins = marginsOf(print, borderlessLoading);

  const foldedChanged = isChanged(print, "color", "media", "mediaType", "borderless");

  const preset = settings && choices ? activePreset(settings, choices) : null;
  const colorWord = settings ? (settings.color ? "A colori" : "Bianco e nero") : "";
  const media = settings && choices ? findMedia(choices, settings.media) : undefined;

  const fronteHelp: ReactNode = single ? (
    "C'è una pagina sola: non c'è un retro."
  ) : twoSided && settings && choices ? (
    <>
      In due giri. {duplex.checked ? "I retro escono storti?" : "Prima volta?"}{" "}
      <InlineAction
        disabled={!!testSheetOff(blocked, printerDown, problem)}
        title={testSheetOff(blocked, printerDown, problem) ?? undefined}
        onClick={() => onTestSheet(choices, settings.color)}
      >
        {duplex.checked ? "Rifai il foglio di prova" : "Stampa il foglio di prova"}
      </InlineAction>
    </>
  ) : (
    "In due giri: ti diciamo quando girare i fogli"
  );

  // Lo scontrino: i fogli, come escono, l'inchiostro prima e dopo
  const how =
    settings && order
      ? [
          settings.copies > 1 ? `${settings.copies} copie` : null,
          pagesMode === "choose" && draft.range.trim() && !draft.rangeError && formatRange(order, 0).length <= 12
            ? `pagine ${formatRange(order, 0)}`
            : settings.color
              ? "a colori"
              : "in bianco e nero",
          photo ? QUALITY_WORDS[settings.quality] : twoSided ? "fronte e retro" : "solo fronte",
        ]
          .filter(Boolean)
          .join(", ")
      : "";
  const ink = sheets && settings && choices && order ? inkEstimate(settings, choices, order.length, inks) : null;

  return (
    <div hidden={hidden} className={panelBody}>
      <div role="tabpanel" id={tabPanelId("Stampa")} aria-labelledby={tabId("Stampa")} className={panelContent}>
        {notice}
        <Unfold open={!folded}>
          <div className={css({ display: "flex", gap: "8px", mb: "6px" })}>
            <PresetButton
              on={preset === "document"}
              disabled={!choices}
              icon={<DocIcon on={preset === "document"} />}
              title="Documento"
              detail="A4 comune"
              onClick={() => choosePreset("document")}
            />
            <PresetButton
              on={preset === "photo"}
              disabled={!choices}
              icon={<ImageIcon size={20} strokeWidth={2} aria-hidden="true" style={{ color: token.var(preset === "photo" ? "colors.focusRing" : "colors.muted") }} />}
              title="Foto"
              detail="10×15 lucida"
              onClick={() => choosePreset("photo")}
            />
          </div>
        </Unfold>

        <CopiesRow print={print} />

        {!photo && (
          <Row label="Pagine">
            <Segmented<"all" | "choose">
              inline
              hideLabel
              label="Pagine"
              value={pagesMode}
              disabled={!draft.list}
              options={[
                { value: "all", label: "Tutte" },
                { value: "choose", label: "Scegli" },
              ]}
              onChange={(v) => {
                draft.setPicking(v === "choose");
                setUnfolded(false);
                if (v === "all") draft.setRange("");
              }}
            />
          </Row>
        )}
        <Unfold open={pagesMode === "choose"}>
          <PagesField draft={draft} />
        </Unfold>

        {folded && (
          <button
            type="button"
            className={foldedChanged ? summaryRowChanged : summaryRow}
            data-changed={foldedChanged || undefined}
            aria-expanded={false}
            onClick={() => {
              focusRows.current = true;
              setUnfolded(true);
            }}
          >
            <span className={rowLabel}>Colore, carta, margini</span>
            <span className={summaryValue}>
              {[colorWord, settings && choices ? paperShort(settings, choices) : "…", margins.borderless ? "senza bordi" : "normali"].join(", ")}{" "}
              {/* In linea con il testo, come nella tavola (il preflight fa degli svg dei blocchi) */}
              <ChevronDown size={13} strokeWidth={2} aria-hidden="true" className={css({ display: "inline", verticalAlign: "baseline" })} />
            </span>
          </button>
        )}
        {/* Prende il posto della riga chiusa, alta 48 px */}
        <Unfold open={!folded} swap={48}>
          <div ref={unfoldedRows} className={css({ display: "contents" })}>
            <ColorRow print={print} />
            <PaperRow print={print} open={paperOpen} onOpen={setPaperOpen} />
            <MarginsRow print={print} margins={margins} />
            <QualityRow print={print} last={photo} />
          </div>
        </Unfold>
        <MarginsNews margins={margins} />

        {photo ? (
          <p className={onePhoto}>{ONE_PHOTO}</p>
        ) : (
          <Row roomy label="Fronte e retro" labelId="duplex-label" help={fronteHelp} helpId="duplex-help" last changed={isChanged(print, "duplex")}>
            <RowSwitch
              labelId="duplex-label"
              helpId="duplex-help"
              on={twoSided}
              disabled={!settings || single}
              onChange={(on) => change({ duplex: on })}
            />
          </Row>
        )}
      </div>

      <div className={panelFooter}>
        {/* Per il lettore di schermo il riepilogo per intero, o il motivo per non stampare */}
        <div aria-live="polite">
          {sheets && ready && (
            <span className={css({ srOnly: true })}>
              {sheets.head}
              {sheets.copies && ` ${sheets.copies}`}
            </span>
          )}
          <Unfold open={!!hint}>
            <p className={hintRow} style={{ color: token.var(hintError ? "colors.error" : "colors.muted") }}>
              {hint}
            </p>
          </Unfold>
        </div>
        {sheets && media && (
          <Receipt sheets={sheets.sheets} media={media} how={how} ink={ink} />
        )}
        <Unfold open={!!shownWarning}>
          <p role="status" className={warningRow} style={{ color: token.var(shownWarning?.stops ? "colors.error" : "colors.warningText") }}>
            <TriangleAlert size={15} strokeWidth={2} aria-hidden="true" className={css({ flex: "none" })} />
            {shownWarning?.text}
          </p>
        </Unfold>
        <button
          type="button"
          className={printButton}
          disabled={!ready}
          title={blocked}
          onClick={() => settings && choices && order && onPrint(settings, choices, order)}
        >
          <Printer size={16} strokeWidth={2} aria-hidden="true" />
          {printLabel(order?.length ?? null, twoSided, settings?.copies, photo)}
        </button>
      </div>
    </div>
  );
}

/** Perché ora il foglio di prova non si stampa; null: si può */
const testSheetOff = (blocked: string | undefined, printerDown: boolean, problem: string | null) =>
  blocked ?? (printerDown ? "La stampante non risponde" : problem);

/** Un preset in cima al pannello: un'icona, il nome e la carta */
function PresetButton({
  on,
  disabled,
  icon,
  title,
  detail,
  onClick,
}: {
  on: boolean;
  disabled: boolean;
  icon: ReactNode;
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} className={on ? presetOn : presetOff} onClick={onClick}>
      {icon}
      <span>
        <b className={presetTitle}>{title}</b>
        <span className={css({ fontSize: "12px", color: "muted" })}>{detail}</span>
      </span>
    </button>
  );
}

/** Il foglio con le righe del preset Documento, disegnato come nella tavola */
function DocIcon({ on }: { on: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={css({ flex: "none" })}
      style={{ color: token.var(on ? "colors.focusRing" : "colors.muted") }}
    >
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </svg>
  );
}

// Più alto degli altri pulsanti: è quello che si cerca con gli occhi
export const printButton = css(buttonPrimaryRaw, { minH: "46px" });

/** Il pannello dell'editor: la riga delle schede e il contenuto della scheda scelta */
export const panel = css({
  display: "flex",
  flexDirection: "column",
  minH: 0,
  bg: "card",
  borderLeft: "1px solid {colors.divider}",
});

const tabList = css({ display: "flex", w: "100%", p: "2px", borderRadius: "button", bg: "soft" });
const tabRaw = css.raw({
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  h: "28px",
  px: "11px",
  border: 0,
  borderRadius: "6px",
  bg: "transparent",
  fontSize: "13px",
  lineHeight: 1.4,
  fontWeight: "medium",
  color: "ctl.segText",
  whiteSpace: "nowrap",
  transition: "background {durations.ctl} {easings.ctl}, color {durations.ctl} {easings.ctl}",
  "&:hover": { bg: "ctl.segHover", color: "text" },
  "&:active, &:active:hover": { bg: "ctl.segActive", color: "ctl.segActiveText" },
});
const tab = css(tabRaw);
const tabOn = css(tabRaw, segOnRaw, {
  "&:hover, &:active, &:active:hover": { bg: "ctl.segOn", color: "ctl.segOnText" },
});

const presetRaw = css.raw({
  flex: 1,
  minW: 0,
  display: "flex",
  alignItems: "center",
  gap: "10px",
  p: "10px",
  border: 0,
  borderRadius: "9px",
  bg: "transparent",
  color: "text",
  textAlign: "left",
  fontSize: "15px",
  lineHeight: 1.4,
  boxShadow: "inset 0 0 0 1px {colors.editor.presetLine}",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { bg: "ctl.secondaryHover" },
  _disabled: { color: "ctl.offText", cursor: "not-allowed" },
});
const presetOff = css(presetRaw);
// Il preset scelto: l'anello e l'icona del colore della scelta, che al buio è
// più chiaro del pulsante (`--ink` di cp/editor-scuro.html), e lo sfondo della selezione
const presetOn = css(presetRaw, {
  bg: "ctl.menuOpen",
  boxShadow: "inset 0 0 0 2px {colors.focusRing}",
  "&:hover:enabled": { bg: "ctl.menuOpen" },
});
const presetTitle = css({ display: "block", fontSize: "14px", fontWeight: "bold" });

const onePhoto = css({ m: 0, mt: "12px", fontSize: "13px", color: "muted" });

export const hintRow = css({ m: 0, mb: "10px", display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px", fontSize: "13px" });
export const warningRow = css({ m: 0, mb: "10px", display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: "medium" });
