// «Altre opzioni» del pannello Stampa (design/proposte-ux/b2-editor-stampa.html,
// stato 03): le pagine, la qualità, il fronte e retro e il senza bordi.
// Chiuse di solito: chi stampa un documento non le tocca.
import { useState, type ReactNode } from "react";
import { css } from "../../../../styled-system/css";
import { token } from "../../../../styled-system/tokens";
import { Segmented } from "../../../components/Segmented";
import { MAX_RANGE_CHARS } from "../../../lib/pageRange";
import type { PrintChoices, PrintSettings } from "../../../lib/printOptions";
import type { DuplexSetup } from "../../../lib/storage";
import type { PrintDraft } from "../../../lib/usePrintDraft";
import type { PrintSettingsState } from "../../../lib/usePrintSettings";
import { field } from "../../../ui";

export const BORDERLESS_NO = "Solo su carta fotografica. Con buste e Legal non si può.";

const QUALITY_PLACEHOLDER = [
  { value: "draft" as const, label: "Bozza", disabled: true },
  { value: "normal" as const, label: "Normale", disabled: true },
  { value: "high" as const, label: "Alta", disabled: true },
];

export function MoreOptions({
  draft,
  print,
  borderlessLoading,
  single,
  duplex,
  testSheetOff,
  onTestSheet,
}: {
  draft: PrintDraft;
  print: PrintSettingsState;
  borderlessLoading: boolean;
  /** Una pagina sola da stampare: niente da girare */
  single: boolean;
  duplex: DuplexSetup;
  /** Perché ora il foglio di prova non si stampa; null: si può */
  testSheetOff: string | null;
  onTestSheet: (choices: PrintChoices, color: boolean) => void;
}) {
  const { settings, choices, change } = print;
  // "Scegli" resta scelto anche col campo vuoto, finché non si torna a "Tutte"
  const [choosing, setChoosing] = useState(false);
  const pagesMode = choosing || draft.range !== "" || !!draft.rangeError ? "choose" : "all";
  const twoSided = !!settings?.duplex && !single;

  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "18px" })}>
      <div className={css({ display: "flex", flexDirection: "column", gap: "8px" })}>
        <Segmented<"all" | "choose">
          label="Pagine"
          value={pagesMode}
          disabled={!draft.list}
          options={[
            { value: "all", label: "Tutte" },
            { value: "choose", label: "Scegli" },
          ]}
          onChange={(v) => {
            setChoosing(v === "choose");
            if (v === "all") draft.setRange("");
          }}
        />
        {pagesMode === "choose" && (
          <>
            <input
              className={field}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              aria-label="Quali pagine"
              aria-describedby="pages-help"
              maxLength={MAX_RANGE_CHARS}
              placeholder={draft.pages ? `Tutte (1-${draft.pages})` : "Tutte"}
              value={draft.range}
              disabled={!draft.list}
              aria-invalid={!!draft.rangeError}
              onChange={(e) => draft.setRange(e.target.value)}
            />
            <p
              id="pages-help"
              aria-live="polite"
              className={help}
              style={{ color: token.var(draft.rangeError ? "colors.error" : "colors.muted") }}
            >
              {draft.rangeError ?? "Per esempio 1-3, 5; 5-3 le stampa al contrario. Oppure togli le pagine dalla colonna a sinistra."}
            </p>
          </>
        )}
      </div>

      <Segmented
        label="Qualità"
        value={settings?.quality ?? ""}
        disabled={!choices}
        options={choices?.qualities ?? QUALITY_PLACEHOLDER}
        onChange={(v) => v && change({ quality: v })}
      />

      <Switch
        label="Fronte e retro"
        on={twoSided}
        disabled={!settings || single}
        onChange={(on) => change({ duplex: on })}
      >
        {single ? "C'è una pagina sola: non c'è un retro." : "In due giri: prima i fronti, poi ti diciamo come rimettere i fogli nel vassoio."}
        {twoSided && settings && choices && (
          <>
            {" "}
            {duplex.checked ? "I retro escono storti?" : "Prima volta col fronte/retro?"}{" "}
            <button
              type="button"
              className={linkButton}
              disabled={!!testSheetOff}
              title={testSheetOff ?? undefined}
              onClick={() => onTestSheet(choices, settings.color)}
            >
              {duplex.checked ? "Rifai il foglio di prova" : "Stampa il foglio di prova"}
            </button>
          </>
        )}
      </Switch>

      <Switch
        label="Senza bordi"
        on={print.borderless}
        disabled={!print.borderlessOk}
        onChange={(on) => change({ borderless: on } satisfies Partial<PrintSettings>)}
      >
        {print.borderlessOk
          ? "La foto riempie il foglio: i bordi si tagliano un poco."
          : borderlessLoading && print.wantsBorderless
            ? "Chiedo alla stampante con quali carte si può…"
            : BORDERLESS_NO}
      </Switch>
    </div>
  );
}

/** Un interruttore con la sua spiegazione sotto */
function Switch({
  label,
  on,
  disabled,
  onChange,
  children,
}: {
  label: string;
  on: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  const id = `switch-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "6px" })}>
      <div className={css({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" })}>
        <span id={`${id}-label`} className={css({ fontSize: "15px", fontWeight: "semibold" })} style={{ opacity: disabled ? 0.55 : 1 }}>
          {label}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-help`}
          disabled={disabled}
          onClick={() => onChange(!on)}
          className={track}
          style={{ background: token.var(on ? "colors.primary" : "colors.soft") }}
        >
          <span className={knob} style={{ transform: on ? "translateX(20px)" : "none" }} />
        </button>
      </div>
      <p id={`${id}-help`} className={help}>
        {children}
      </p>
    </div>
  );
}

const help = css({ m: 0, fontSize: "13px", color: "muted", lineHeight: 1.4 });

const track = css({
  position: "relative",
  flexShrink: 0,
  w: "48px",
  h: "28px",
  p: 0,
  border: 0,
  borderRadius: "pill",
  transition: "background .15s",
  cursor: "pointer",
  // Il bersaglio resta grande quanto un dito, anche se l'interruttore è più piccolo
  _before: { content: '""', position: "absolute", inset: "-8px" },
  _disabled: { opacity: 0.45, cursor: "not-allowed" },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
});

const knob = css({
  position: "absolute",
  top: "3px",
  left: "3px",
  w: "22px",
  h: "22px",
  borderRadius: "50%",
  bg: "onPrimary",
  boxShadow: "knob",
  transition: "transform .15s",
});

const linkButton = css({
  border: 0,
  bg: "transparent",
  p: 0,
  color: "primary",
  fontSize: "13px",
  fontWeight: "semibold",
  textDecoration: "underline",
  textUnderlineOffset: "3px",
  _disabled: { opacity: 0.5 },
});
