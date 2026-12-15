// Il modulo della stampa (design/Main.dc.html, vista Stampa): file, carta e opzioni.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FileText, FileUp, Image as ImageIcon, Minus, Plus, Printer, X } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import { Segmented } from "../../components/Segmented";
import { IMAGE_ACCEPT } from "../../lib/imageSize";
import { MAX_RANGE_CHARS, parseRange } from "../../lib/pageRange";
import { isPdf } from "../../lib/pages";
import {
  borderlessFor,
  borderlessMatters,
  canBorderless,
  choicesFor,
  defaultSettings,
  MAX_COPIES,
  summary,
  validateSettings,
  type PrintChoices,
  type PrintSettings,
} from "../../lib/printOptions";
import { loadPrintSettings, savePrintSettings, type DuplexSetup } from "../../lib/storage";
import { plural } from "../../lib/words";
import type { BorderlessState } from "../../lib/useBorderless";
import type { CapabilitiesState } from "../../lib/useCapabilities";
import { formatBytes, type PrintDraft } from "../../lib/usePrintDraft";
import { buttonPrimary, buttonSoft, card, field, iconTile, label, sectionTitle, Spinner, title } from "../../ui";

export function PrintForm({
  caps,
  borderless,
  draft,
  printerDown,
  printerBusy,
  notice,
  blocked,
  duplex,
  onPrint,
  onTestSheet,
}: {
  caps: CapabilitiesState;
  /** Le carte senza bordi, chieste solo se servono (vedi useBorderless) */
  borderless: BorderlessState;
  draft: PrintDraft;
  printerDown: boolean;
  /** La stampante sta già stampando (un altro computer): si può stampare lo stesso */
  printerBusy: boolean;
  /** Un avviso sotto il titolo (la stampante ha cambiato indirizzo) */
  notice?: ReactNode;
  /** Perché ora non si stampa, anche con tutto pronto: una scansione in corso */
  blocked?: string;
  /** Come rimettere i fogli per il fronte/retro su questa stampante */
  duplex: DuplexSetup;
  /** `order`: le pagine da stampare, in ordine */
  onPrint: (settings: PrintSettings, choices: PrintChoices, order: number[]) => void;
  /** Il foglio di prova del fronte/retro, sulla carta della stampante e col colore scelto */
  onTestSheet: (choices: PrintChoices, color: boolean) => void;
}) {
  const c = caps.caps;
  const [saved, setSaved] = useState(() => loadPrintSettings());
  const base = useMemo(() => (c ? choicesFor(c) : null), [c]);
  // Sempre valide per questa stampante: le scelte non offerte tornano ai suoi valori
  const settings = useMemo(() => (base ? defaultSettings(base, saved) : null), [base, saved]);
  const wantsBorderless = !!settings && !!base && borderlessMatters(settings, base);
  const { ensure: ensureBorderless } = borderless;
  useEffect(() => {
    if (wantsBorderless) ensureBorderless();
  }, [wantsBorderless, ensureBorderless]);
  const choices = useMemo(() => base && { ...base, borderless: borderless.media }, [base, borderless.media]);
  const problem = settings && choices ? validateSettings(settings, choices) : null;

  const change = (patch: Partial<PrintSettings>) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSaved(next);
    savePrintSettings(next);
  };

  const pages = draft.pages;
  const range = useMemo(() => (pages ? parseRange(draft.range, pages) : null), [draft.range, pages]);
  const order = range?.ok ? range.pages : null;
  // Fronte/retro con una pagina sola: non c'è niente da girare
  const single = order?.length === 1;
  const twoSided = !!settings?.duplex && !single;
  const borderlessOk = !!settings && !!choices && canBorderless(settings, choices);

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
  } else if (settings.borderless && wantsBorderless && borderless.loading) {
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
  } else if (!draft.file) {
    hint = "Scegli un file per iniziare.";
  } else if (draft.counting || !pages || !range) {
    hint = (
      <>
        <Spinner size={13} /> Conto le pagine…
      </>
    );
  } else if (!range.ok) {
    hint = range.error;
    hintError = true;
  } else {
    const text = summary(settings, choices, range.pages.length);
    hint = printerBusy ? `${text}. La stampante sta finendo un altro lavoro: la tua stampa partirà dopo.` : text;
    ready = true;
  }

  return (
    <>
      <h2 className={sectionTitle}>Stampa</h2>
      {notice}
      <div className={css({ display: "grid", gridTemplateColumns: "minmax(0, 1.25fr) minmax(0, 1fr)", gap: "18px", alignItems: "stretch" })}>
        <section className={card} aria-label="File e carta">
          <FileArea draft={draft} />
          <span className={label} style={{ marginTop: 4 }}>
            Carta
          </span>
          <div className={css({ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "12px" })}>
            <label className={fieldLabel}>
              Formato
              <select
                className={field}
                value={settings?.media ?? ""}
                disabled={!choices}
                onChange={(e) => change({ media: e.target.value })}
              >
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
          <label className={fieldLabel}>
            Pagine
            <input
              className={field}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              maxLength={MAX_RANGE_CHARS}
              placeholder={pages ? `Tutte (1-${pages})` : "Tutte"}
              value={draft.range}
              disabled={!pages}
              aria-invalid={range ? !range.ok : undefined}
              onChange={(e) => draft.setRange(e.target.value)}
            />
          </label>
        </section>

        <section className={card} aria-label="Opzioni">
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
          <Segmented
            label="Qualità"
            value={settings?.quality ?? ""}
            disabled={!choices}
            options={choices?.qualities ?? QUALITY_PLACEHOLDER}
            onChange={(v) => v && change({ quality: v })}
          />
          <Segmented
            label="Lati"
            value={twoSided ? "two" : "one"}
            disabled={!settings}
            options={[
              { value: "one", label: "Solo fronte" },
              {
                value: "two",
                label: "Fronte e retro",
                disabled: single,
                title: single ? "C'è una pagina sola" : "A metà stampa ti dico come rimettere i fogli",
              },
            ]}
            onChange={(v) => change({ duplex: v === "two" })}
          />
          <Segmented
            label="Bordi"
            value={settings && choices && borderlessFor(settings, choices) ? "none" : "with"}
            disabled={!settings}
            options={[
              { value: "with", label: "Con bordi" },
              {
                value: "none",
                label: "Senza bordi",
                disabled: !borderlessOk,
                title: borderlessOk
                  ? "La foto riempie il foglio: i bordi si tagliano un poco"
                  : borderless.loading
                    ? "Chiedo alla stampante con quali carte si può…"
                    : "Senza bordi solo sui formati foto che la stampante permette, mai su buste e Legal",
              },
            ]}
            onChange={(v) => change({ borderless: v === "none" })}
          />
          {/* Sempre presente, per non spostare il resto: vuota se non serve */}
          <p className={css({ m: 0, minH: "20px", fontSize: "13px", color: "muted", lineHeight: 1.4 })}>
            {twoSided && settings && choices && (
              <>
                {duplex.checked ? "I retro escono storti?" : "Prima volta col fronte/retro?"}{" "}
                <button
                  type="button"
                  className={linkButton}
                  style={{ minHeight: 0 }}
                  disabled={!!blocked || printerDown || !!problem}
                  onClick={() => onTestSheet(choices, settings.color)}
                >
                  {duplex.checked ? "Rifai il foglio di prova" : "Stampa il foglio di prova"}
                </button>
              </>
            )}
          </p>
          <span className={css({ flex: 1 })} />
          <p
            aria-live="polite"
            className={css({
              m: 0,
              minH: "40px",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "13px",
              lineHeight: 1.35,
            })}
            style={{ color: token.var(hintError ? "colors.error" : "colors.muted") }}
          >
            {hint}
          </p>
          <button
            type="button"
            className={buttonPrimary}
            style={{ minHeight: 48 }}
            disabled={!ready}
            title={blocked}
            onClick={() => settings && choices && order && onPrint(settings, choices, order)}
          >
            <Printer size={18} strokeWidth={2} aria-hidden="true" />
            {/* Sempre uguale: pagine e copie sono nel riepilogo qui sopra. Se
                cambiasse all'arrivo del conteggio, l'icona si sposterebbe. */}
            Stampa
          </button>
        </section>
      </div>
    </>
  );
}

const QUALITY_PLACEHOLDER = [
  { value: "draft" as const, label: "Bozza", disabled: true },
  { value: "normal" as const, label: "Normale", disabled: true },
  { value: "high" as const, label: "Migliore", disabled: true },
];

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

/** Il riquadro del file: stessa altezza vuoto e pieno. */
function FileArea({ draft }: { draft: PrintDraft }) {
  const input = useRef<HTMLInputElement>(null);
  const pick = () => input.current?.click();
  const { file, dragging } = draft;
  const Icon = file && !isPdf(file) ? ImageIcon : FileText;

  let meta = "";
  if (file) {
    const pages = draft.counting ? "conto le pagine…" : draft.pages ? plural(draft.pages, "pagina", "pagine") : null;
    meta = [pages, formatBytes(file.size)].filter(Boolean).join(" · ");
  }

  return (
    <div
      className={css({
        h: "148px",
        boxSizing: "border-box",
        borderRadius: "14px",
        border: "2px dashed",
        transition: "background .15s, border-color .15s",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: "10px",
        px: "16px",
      })}
      style={{
        background: token.var(dragging ? "colors.soft" : "colors.zone"),
        borderColor: dragging ? token.var("colors.primary") : file ? "transparent" : token.var("colors.fieldBorder"),
      }}
    >
      <input
        ref={input}
        type="file"
        accept={`application/pdf,.pdf,${IMAGE_ACCEPT}`}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) draft.choose(f);
          e.target.value = ""; // lo stesso file si può riscegliere
        }}
      />
      {file ? (
        <>
          <div className={css({ display: "flex", alignItems: "center", gap: "12px" })}>
            <span className={iconTile} style={{ background: token.var("colors.card") }}>
              <Icon size={20} strokeWidth={2} aria-hidden="true" />
            </span>
            <div className={css({ flex: 1, minW: 0, display: "flex", flexDirection: "column", gap: "2px" })}>
              <strong
                data-selectable
                title={file.name}
                className={css({ fontSize: "16px", fontWeight: "semibold", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" })}
              >
                {file.name}
              </strong>
              {/* Una riga sola: "conto le pagine…" andava a capo e poi tornava su */}
              <span className={css({ fontSize: "13px", color: "muted", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" })}>
                {meta}
              </span>
            </div>
            <button type="button" className={buttonSoft} style={{ fontSize: 14, padding: "0 14px" }} onClick={pick}>
              Cambia file
            </button>
            <button type="button" className={roundButton} aria-label="Togli il file" onClick={draft.clear}>
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <span className={css({ fontSize: "13px", color: "muted", textAlign: "center" })}>
            {dragging ? "Lascia qui il file per sostituirlo" : "Trascina qui un altro file per sostituirlo"}
          </span>
        </>
      ) : (
        <div className={css({ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" })}>
          <span className={css({ display: "flex", alignItems: "center", gap: "10px", fontSize: "15px", color: "muted" })}>
            <FileUp size={20} strokeWidth={2} aria-hidden="true" />
            {dragging ? "Lascia qui il file" : "Trascina qui un PDF o una foto"}
          </span>
          <button type="button" className={buttonPrimary} onClick={pick}>
            Scegli file
          </button>
        </div>
      )}
    </div>
  );
}
