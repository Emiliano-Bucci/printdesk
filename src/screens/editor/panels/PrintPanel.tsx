// Il pannello Stampa dell'editor (tavole cp/editor.html, cp/editor-foto.html,
// cp/editor-pagine.html): i preset Documento e Foto, le righe Copie, Pagine,
// Colore, Carta, Margini, Qualità e Fronte e retro, e in fondo lo scontrino
// con i fogli, l'inchiostro prima e dopo e il pulsante che dice cosa stampa.
// Sopra, nel pannello dell'editor, la riga delle schede (PanelTabs): Stampa,
// Salva (SavePanel) e Condividi (SharePanel).
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, Image as ImageIcon, Minus, Plus, Printer, TriangleAlert } from "lucide-react";
import { css, cx } from "../../../../styled-system/css";
import { token } from "../../../../styled-system/tokens";
import { formatRange, chosenPages } from "../../../lib/pageRange";
import { isPdfName } from "../../../lib/pages";
import {
  activePreset,
  findMedia,
  inkEstimate,
  isEnvelope,
  MAX_COPIES,
  paperLabel,
  paperShort,
  paperSize,
  presetSettings,
  sheetSummary,
  type InkChange,
  type InkLevels,
  type Preset,
  type PrintChoices,
  type PrintSettings,
} from "../../../lib/printOptions";
import { Segmented, segOnRaw, type SegmentOption } from "../../../components/Segmented";
import type { DuplexSetup } from "../../../lib/storage";
import type { CapabilitiesState } from "../../../lib/useCapabilities";
import type { PrintDraft } from "../../../lib/usePrintDraft";
import type { PrintSettingsState } from "../../../lib/usePrintSettings";
import { plural } from "../../../lib/words";
import { buttonPrimaryRaw, field, Spinner } from "../../../ui";
import { InlineAction, PagesField, Row, RowSwitch, summaryRow, summaryRowChanged, summaryValue, rowLabel } from "./MoreOptions";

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
export const tabId = (name: EditorTab) => `scheda-${name.toLowerCase()}`;
export const tabPanelId = (name: EditorTab) => `pannello-${name.toLowerCase()}`;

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
export function PanelTabs({ current, onChange }: { current: EditorTab; onChange: (tab: EditorTab) => void }) {
  return (
    <div className={css({ px: "18px", pt: "14px" })}>
      <div role="tablist" aria-label="Cosa fare col documento" onKeyDown={onTabKey} className={tabList}>
        {TABS.map((name) => (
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

const QUALITY_PLACEHOLDER: SegmentOption<PrintSettings["quality"]>[] = [
  { value: "draft", label: "Bozza", disabled: true },
  { value: "normal", label: "Normale", disabled: true },
  { value: "high", label: "Alta", disabled: true },
];

const BORDERLESS_FILLS = "La foto riempie il foglio: i bordi si tagliano un poco";
const BORDERLESS_NONE = "Questa stampante non stampa senza bordi.";
const BORDERLESS_UNKNOWN = "La stampante non ha risposto: non so se stampa senza bordi.";
const BORDERLESS_ENVELOPE = "Con le buste non si stampa senza bordi.";
const BORDERLESS_PAPER = "Senza bordi solo su carta fotografica: con questa carta si stampa con i margini.";
const BORDERLESS_SIZE = "Con questa carta si stampa con i margini.";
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
  } else if (print.borderlessAsking || (settings.borderless && print.wantsBorderless && borderlessLoading)) {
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

  const envelope = !!settings && isEnvelope(settings);
  // Senza bordi si mostra scelto quando lo è davvero, o mentre si chiede alla stampante
  const borderlessShown =
    !envelope && (print.borderlessAsking || (!!settings?.borderless && (print.borderless || print.borderlessPending || borderlessLoading)));
  const news = print.borderlessNews;
  // Perché Margini non è quello che ci si aspetta: si legge sotto la riga
  let marginNote: string | null = null;
  if (news) marginNote = news.kind === "never" ? BORDERLESS_NONE : news.kind === "unknown" ? BORDERLESS_UNKNOWN : null;
  else if (envelope) marginNote = BORDERLESS_ENVELOPE;
  else if (settings?.borderless && !borderlessShown) {
    if (choices && !choices.zeroMargins) marginNote = BORDERLESS_NONE;
    // Carta comune: la stampante non lo fa di sicuro, e non glielo si chiede
    else if (!print.wantsBorderless) marginNote = BORDERLESS_PAPER;
    else if (print.borderlessFailed) marginNote = BORDERLESS_UNKNOWN;
    else marginNote = choices?.borderless.length ? BORDERLESS_SIZE : BORDERLESS_NONE;
  }
  const switched = news?.kind === "paper" ? news.paper : null;
  const marginHelp = switched ? `Senza bordi si stampa su ${switched}: ho cambiato la carta.` : (marginNote ?? (borderlessShown ? BORDERLESS_FILLS : null));

  const changed = (...keys: (keyof PrintSettings)[]) => keys.some((k) => print.changed.has(k));
  const foldedChanged = changed("color", "media", "mediaType", "borderless");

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
    <div hidden={hidden} className={body}>
      <div role="tabpanel" id={tabPanelId("Stampa")} aria-labelledby={tabId("Stampa")} className={content}>
        <div className={noticeBox}>{notice}</div>
        {!folded && (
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
        )}

        <Row label="Copie" changed={changed("copies")}>
          <span className={stepper}>
            <button
              type="button"
              className={stepButton}
              aria-label="Una copia in meno"
              disabled={!settings || settings.copies <= 1}
              onClick={() => settings && change({ copies: settings.copies - 1 })}
            >
              <Minus size={14} strokeWidth={2} aria-hidden="true" />
            </button>
            <b aria-live="polite" className={stepCount}>
              {settings?.copies ?? 1}
            </b>
            <button
              type="button"
              className={stepButton}
              aria-label="Una copia in più"
              disabled={!settings || settings.copies >= MAX_COPIES}
              onClick={() => settings && change({ copies: settings.copies + 1 })}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          </span>
        </Row>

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
        {pagesMode === "choose" && <PagesField draft={draft} />}

        {folded ? (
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
              {[colorWord, settings && choices ? paperShort(settings, choices) : "…", borderlessShown ? "senza bordi" : "normali"].join(", ")}{" "}
              {/* In linea con il testo, come nella tavola (il preflight fa degli svg dei blocchi) */}
              <ChevronDown size={13} strokeWidth={2} aria-hidden="true" className={css({ display: "inline", verticalAlign: "baseline" })} />
            </span>
          </button>
        ) : (
          <div ref={unfoldedRows} className={css({ display: "contents" })}>
            <Row label="Colore" changed={changed("color")}>
              <Segmented
                inline
                hideLabel
                label="Colore"
                value={settings ? (settings.color ? "color" : "mono") : ""}
                disabled={!choices}
                options={[
                  { value: "color", label: "A colori", disabled: !choices?.color },
                  { value: "mono", label: "Bianco e nero", disabled: !choices?.monochrome },
                ]}
                onChange={(v) => change({ color: v === "color" })}
              />
            </Row>
            <Row label="Carta" labelId="paper-label" changed={changed("media", "mediaType")}>
              <button
                type="button"
                className={paperButton}
                aria-labelledby="paper-label paper-value"
                aria-expanded={paperOpen}
                aria-controls={paperOpen ? "paper-menu" : undefined}
                disabled={!choices}
                onClick={() => setPaperOpen(!paperOpen)}
              >
                <span id="paper-value">{settings && choices ? paperLabel(settings, choices) : "…"}</span>
                <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            </Row>
            {paperOpen && settings && choices && (
              <div id="paper-menu" className={paperMenu}>
                <label className={fieldLabel}>
                  Formato
                  <select className={field} value={settings.media} onChange={(e) => change({ media: e.target.value })}>
                    {choices.media.map((m) => (
                      <option key={m.keyword} value={m.keyword}>
                        {m.label}
                      </option>
                    ))}
                    {choices.otherMedia.length > 0 && (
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
                  <select className={field} value={settings.mediaType} onChange={(e) => change({ mediaType: e.target.value })}>
                    {choices.mediaTypes.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <Row label="Margini" help={marginHelp} helpId="margins-help" changed={changed("borderless")}>
              <Segmented<"normal" | "borderless">
                inline
                hideLabel
                label="Margini"
                describedBy={marginHelp ? "margins-help" : undefined}
                value={settings ? (borderlessShown ? "borderless" : "normal") : ""}
                disabled={!choices}
                options={[
                  { value: "normal", label: "Normali" },
                  // Con le buste il senza bordi non si offre: la riga lo spiega
                  ...(envelope ? [] : [{ value: "borderless" as const, label: "Senza bordi" }]),
                ]}
                onChange={(v) => (v === "borderless" ? print.chooseBorderless() : change({ borderless: false }))}
              />
            </Row>
            <Row label="Qualità" last={photo} changed={changed("quality")}>
              <Segmented
                inline
                hideLabel
                label="Qualità"
                value={settings?.quality ?? ""}
                disabled={!choices}
                options={choices?.qualities ?? QUALITY_PLACEHOLDER}
                onChange={(v) => change({ quality: v })}
              />
            </Row>
          </div>
        )}
        {/* La carta cambiata da sola, o perché il senza bordi non c'è. Sempre montata: un cambio si annuncia solo in una regione che c'era già */}
        <span id="margins-news" aria-live="polite" className={css({ srOnly: true })}>
          {switched ? `Carta cambiata: ${switched}.` : marginNote === BORDERLESS_NONE || marginNote === BORDERLESS_UNKNOWN ? marginNote : null}
        </span>

        {photo ? (
          <p className={onePhoto}>{ONE_PHOTO}</p>
        ) : (
          <Row label="Fronte e retro" labelId="duplex-label" help={fronteHelp} helpId="duplex-help" last changed={changed("duplex")}>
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

      <div className={footer}>
        {/* Per il lettore di schermo il riepilogo per intero, o il motivo per non stampare */}
        <div aria-live="polite">
          {sheets && ready && (
            <span className={css({ srOnly: true })}>
              {sheets.head}
              {sheets.copies && ` ${sheets.copies}`}
            </span>
          )}
          {hint && (
            <p className={hintRow} style={{ color: token.var(hintError ? "colors.error" : "colors.muted") }}>
              {hint}
            </p>
          )}
        </div>
        {sheets && media && (
          <div className={css({ display: "flex", flexDirection: "column", gap: "10px", mb: "10px" })}>
            <div className={css({ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "12px" })}>
              <b className={receiptSheets}>
                {plural(sheets.sheets, "foglio", "fogli")} {paperSize(media)}
              </b>
              <span className={css({ fontSize: "13px", color: "muted", textAlign: "right" })}>{how}</span>
            </div>
            {ink && (ink.black || ink.color) && (
              <div title="Una stima, dalla resa dichiarata delle cartucce HP 302" className={css({ display: "contents" })}>
                <span className={css({ srOnly: true })}>Inchiostro prima e dopo la stampa, una stima:</span>
                {ink.black && <InkRow label="Nero" ink={ink.black} fill={token.var("colors.editor.inkBlack")} />}
                {ink.color && <InkRow label="Colore" ink={ink.color} fill={TRICOLOR} />}
              </div>
            )}
          </div>
        )}
        {shownWarning && (
          <p role="status" className={warningRow} style={{ color: token.var(shownWarning.stops ? "colors.error" : "colors.warningText") }}>
            <TriangleAlert size={15} strokeWidth={2} aria-hidden="true" className={css({ flex: "none" })} />
            {shownWarning.text}
          </p>
        )}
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

const TRICOLOR = `linear-gradient(90deg, ${token("colors.ink.cyan")} 0 33.4%, ${token("colors.ink.magenta")} 33.4% 66.7%, ${token("colors.ink.yellow")} 66.7%)`;

/** Una cartuccia nello scontrino: la barra fino a dopo la stampa, la parte che si consuma tratteggiata, e le cifre */
function InkRow({ label, ink, fill }: { label: string; ink: InkChange; fill: string }) {
  return (
    <div className={css({ display: "flex", alignItems: "center", gap: "10px", fontSize: "12.5px" })}>
      <span className={css({ w: "44px", color: "muted" })}>{label}</span>
      <span aria-hidden="true" className={inkTrack}>
        <span className={inkPart} style={{ left: 0, width: `${ink.after}%`, background: fill }} />
        <span className={cx(inkPart, inkUsed)} style={{ left: `${ink.after}%`, width: `${ink.before - ink.after}%` }} />
      </span>
      <span className={inkValue}>
        {ink.before} → {ink.after}%
      </span>
    </div>
  );
}

// Più alto degli altri pulsanti: è quello che si cerca con gli occhi
const printButton = css(buttonPrimaryRaw, { minH: "46px" });

/** Il pannello dell'editor: la riga delle schede e il contenuto della scheda scelta */
export const panel = css({
  display: "flex",
  flexDirection: "column",
  minH: 0,
  bg: "card",
  borderLeft: "1px solid {colors.divider}",
});

// Il contenuto della scheda Stampa e lo scontrino, nel testo delle tavole cp
// (15 px, interlinea 1,4); nascosto con un'altra scheda
const body = css({
  flex: 1,
  minH: 0,
  display: "flex",
  flexDirection: "column",
  fontSize: "15px",
  lineHeight: 1.4,
  "&[hidden]": { display: "none" },
});
const content = css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", flexDirection: "column", pt: "12px", px: "18px" });
// Gli avvisi in cima (la stampante ha cambiato indirizzo, le impostazioni cambiate): niente spazio se non ci sono
const noticeBox = css({ display: "flex", flexDirection: "column", gap: "12px", mb: "12px", "&:empty": { display: "none" } });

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
  transition: "background .15s, color .15s",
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
  transition: "background .15s, box-shadow .15s",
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

const stepper = css({ display: "inline-flex", alignItems: "center", gap: "10px" });
const stepButton = css({
  w: "28px",
  h: "28px",
  p: 0,
  border: 0,
  borderRadius: "7px",
  bg: "ctl.surface",
  color: "text",
  display: "grid",
  placeItems: "center",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  transition: "background .15s, box-shadow .15s",
  "&:hover:enabled": { bg: "ctl.secondaryHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.secondaryActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  _disabled: { color: "ctl.offText", cursor: "not-allowed" },
});
const stepCount = css({ minW: "14px", textAlign: "center", fontWeight: "bold", fontVariantNumeric: "tabular-nums" });

// Il menu della carta (`.sel` delle tavole): 30 px, la carta scelta e la
// freccia, con gli stati di `menuButton` (ui.tsx), che è alto 36
const paperButton = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  h: "30px",
  px: "10px",
  border: 0,
  borderRadius: "7px",
  bg: "ctl.surface",
  color: "text",
  fontSize: "13.5px",
  lineHeight: 1.4,
  whiteSpace: "nowrap",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  transition: "background .15s, box-shadow .15s",
  "&:hover:enabled": { bg: "ctl.menuHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.menuActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&[aria-expanded=true], &[aria-expanded=true]:hover:enabled": { bg: "ctl.menuOpen", boxShadow: "inset 0 0 0 2px {colors.focusRing}" },
  _disabled: { bg: "ctl.fieldOff", color: "ctl.offText", boxShadow: "inset 0 0 0 1px {colors.divider}", cursor: "not-allowed" },
});
const paperMenu = css({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "10px",
  py: "12px",
  borderBottom: "1px solid {colors.rowDivider}",
});
const fieldLabel = css({ display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px", color: "muted", minW: 0 });

const onePhoto = css({ m: 0, mt: "12px", fontSize: "13px", color: "muted" });

const footer = css({
  display: "flex",
  flexDirection: "column",
  pt: "14px",
  px: "18px",
  pb: "16px",
  borderTop: "1px solid {colors.divider}",
  bg: "editor.receipt",
});
const hintRow = css({ m: 0, mb: "10px", display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px", fontSize: "13px" });
const warningRow = css({ m: 0, mb: "10px", display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: "medium" });
const receiptSheets = css({ fontSize: "18px", fontWeight: "bold", fontVariantNumeric: "tabular-nums" });
const inkTrack = css({ flex: 1, h: "8px", borderRadius: "4px", bg: "ctl.rowTrack", position: "relative", overflow: "hidden" });
const inkPart = css({ position: "absolute", top: 0, bottom: 0 });
const inkUsed = css({
  background:
    "repeating-linear-gradient(45deg, {colors.editor.inkHatch} 0 2px, {colors.ctl.rowTrack} 2px 4px)",
});
const inkValue = css({ w: "70px", textAlign: "right", fontWeight: "semibold", fontVariantNumeric: "tabular-nums" });

const linkButton = css({
  border: 0,
  bg: "transparent",
  p: 0,
  color: "ctl.ghostText",
  fontSize: "inherit",
  lineHeight: "inherit",
  fontWeight: "semibold",
  textDecoration: "underline",
  transition: "color .15s",
  "&:hover:enabled": { color: "text" },
  "&:active:enabled": { color: "ctl.segActiveText" },
  _disabled: { opacity: 0.5 },
});
