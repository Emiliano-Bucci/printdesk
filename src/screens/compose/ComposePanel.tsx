// Il pannello «Foglio e stampa» (componi/vuoto.html e stampa.html): la carta e il verso del foglio, le stesse righe
// del pannello Stampa dell'editor, e in fondo quanti fogli escono.
import { useState, type ReactNode } from "react";
import { Printer } from "lucide-react";
import { css, cx } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import { MovedCard } from "../../components/MovedCard";
import { Unfold } from "../../components/Reveal";
import { Segmented } from "../../components/Segmented";
import { setLandscape } from "../../lib/composition";
import type { Rect } from "../../lib/crop";
import { describe, printNotice } from "../../lib/describe";
import { inkEstimate, sheetSummary } from "../../lib/printOptions";
import type { DuplexSetup } from "../../lib/storage";
import type { CapabilitiesState } from "../../lib/useCapabilities";
import type { CompositionState } from "../../lib/useComposition";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import type { PrintSettingsState } from "../../lib/usePrintSettings";
import { plural } from "../../lib/words";
import { panelBody, panelContent, panelFooter, Row, RowSwitch } from "../editor/panels/MoreOptions";
import { hintRow, panel, PanelTabs, printButton, tabId, tabPanelId } from "../editor/panels/PrintPanel";
import {
  ColorRow,
  CopiesRow,
  MarginsNews,
  marginsOf,
  MarginsRow,
  PaperRow,
  PRINTER_BUSY,
  printerProblem,
  PrinterWarning,
  QualityRow,
  Receipt,
  testSheetOff,
  TWO_SIDED_HELP,
  TwoSidedHelp,
} from "../editor/panels/PrintRows";
import { CropPanel } from "./CropPanel";
import { ElementPanel } from "./ElementPanel";

/** Le schede, quando c'è un elemento scelto */
const TABS = ["Elemento", "Foglio e stampa"] as const;
type Tab = (typeof TABS)[number];

const BORDERLESS_FILLS = "Si stampa fino al bordo del foglio";
const EMPTY = "Metti qualcosa sul foglio per stamparlo.";
const OPENING = "Apro quello che hai aggiunto…";

/** "Stampa il foglio", "Stampa 2 fogli × 3" con le copie, o il primo giro del fronte e retro */
function buttonLabel(sheets: number, empty: boolean, twoSided: boolean, copies: number): string {
  if (empty) return "Stampa";
  if (twoSided) return "Stampa i fronti (1° giro)";
  return `Stampa ${sheets === 1 ? "il foglio" : plural(sheets, "foglio", "fogli")}${copies > 1 ? ` × ${copies}` : ""}`;
}

export function ComposePanel({
  work,
  caps,
  borderlessLoading,
  print,
  state,
  duplex,
  blocked,
  area,
  locked,
  onLock,
  onPrint,
  onTestSheet,
  replaces,
  top,
}: {
  work: CompositionState;
  caps: CapabilitiesState;
  borderlessLoading: boolean;
  print: PrintSettingsState;
  state: PrinterStatusState;
  duplex: DuplexSetup;
  blocked?: string;
  /** Dove la stampante arriva; null finché non si sa */
  area: Rect | null;
  /** Le proporzioni degli elementi sono bloccate */
  locked: boolean;
  onLock: (locked: boolean) => void;
  onPrint: () => void;
  onTestSheet: () => void;
  /** Il documento con una stampa da riprendere, che stampando da qui si perde */
  replaces?: string;
  /** Sopra tutto: un documento arrivato dal Mac */
  top?: ReactNode;
}) {
  const { status, error } = state;
  const { composition, chosen, edit } = work;
  // Scelto un altro elemento si torna alla sua scheda
  const [picked, setPicked] = useState<{ element: string; tab: Tab } | null>(null);
  const tab: Tab = !chosen ? "Foglio e stampa" : picked?.element === chosen.id ? picked.tab : "Elemento";
  const { settings, choices, media, change } = print;
  const [paperOpen, setPaperOpen] = useState(false);
  const margins = marginsOf(print, borderlessLoading, BORDERLESS_FILLS);

  const count = composition.sheets.length;
  const several = count > 1;
  const empty = composition.sheets.every((s) => s.elements.length === 0);
  const twoSided = several && !!settings?.duplex;
  const printerDown = !status && !!error;
  const problem =
    (work.opening && { hint: OPENING, error: false }) ||
    (empty && { hint: EMPTY, error: false }) ||
    printerProblem({ blocked, caps, print, borderlessLoading, printerDown });
  // Si può stampare: resta quello che la stampante dice, prima quello che la ferma
  const notice = !problem && status ? printNotice(describe(status)) : null;
  const wait = !problem && !notice?.stops && status?.state === "processing" ? PRINTER_BUSY : null;
  const hint = problem?.hint ?? wait;
  const testOff = testSheetOff(work.opening ? OPENING : blocked, printerDown, print.problem);

  const level = (kind: "black" | "color") => status?.markers.find((m) => m.kind === kind)?.level ?? null;
  const how = settings
    ? [settings.copies > 1 && `${settings.copies} copie`, settings.color ? "a colori" : "in bianco e nero", twoSided ? "fronte e retro" : "solo fronte"]
        .filter(Boolean)
        .join(", ")
    : "";

  if (work.cropping) {
    return (
      <aside aria-label="Pannello" className={panel}>
        {top}
        <CropPanel work={work} cropping={work.cropping} />
      </aside>
    );
  }
  return (
    <aside aria-label="Pannello" className={panel}>
      {top}
      {chosen && (
        <PanelTabs<Tab> label="Elemento o foglio" tabs={TABS} current={tab} onChange={(t) => setPicked({ element: chosen.id, tab: t })} />
      )}
      <div className={panelBody}>
        {chosen && tab === "Elemento" && (
          <div role="tabpanel" id={tabPanelId("Elemento")} aria-labelledby={tabId("Elemento")} className={panelContent}>
            {/* Un altro elemento, altri campi: quello che si stava scrivendo non passa da uno all'altro */}
            <ElementPanel key={chosen.id} work={work} element={chosen} area={area} locked={locked} onLock={onLock} />
          </div>
        )}
        <div
          hidden={tab !== "Foglio e stampa"}
          {...(chosen && { role: "tabpanel", id: tabPanelId("Foglio e stampa"), "aria-labelledby": tabId("Foglio e stampa") })}
          className={sheetContent}
        >
          {!chosen && <h2 className={title}>Foglio e stampa</h2>}
          <Unfold open={!!state.moved}>
            <div className={css({ pb: "12px" })}>
              <MovedCard state={state} />
            </div>
          </Unfold>
          <PaperRow print={print} open={paperOpen} onOpen={setPaperOpen} />
          <Row label="Verso">
            <Segmented<"portrait" | "landscape">
              inline
              hideLabel
              label="Verso"
              value={composition.landscape ? "landscape" : "portrait"}
              options={[
                { value: "portrait", label: "Verticale" },
                { value: "landscape", label: "Orizzontale" },
              ]}
              onChange={(v) => edit((c) => setLandscape(c, v === "landscape"))}
            />
          </Row>
          <MarginsRow print={print} margins={margins} />
          <MarginsNews margins={margins} />
          <ColorRow print={print} />
          <QualityRow print={print} />
          <CopiesRow print={print} last={!several} />
          <Unfold open={several}>
            <Row
              roomy
              last
              label="Fronte e retro"
              labelId="duplex-label"
              help={twoSided ? <TwoSidedHelp checked={duplex.checked} off={testOff} onTest={onTestSheet} /> : TWO_SIDED_HELP}
              helpId="duplex-help"
            >
              <RowSwitch labelId="duplex-label" helpId="duplex-help" on={twoSided} disabled={!settings} onChange={(on) => change({ duplex: on })} />
            </Row>
          </Unfold>
        </div>

        <div className={panelFooter}>
          <div aria-live="polite">
            <Unfold open={!!hint}>
              <p className={hintRow} style={{ color: token.var(problem?.error ? "colors.error" : "colors.muted") }}>
                {hint}
              </p>
            </Unfold>
          </div>
          <Unfold open={!empty && !!replaces}>
            <p className={hintRow} style={{ color: token.var("colors.muted") }}>{`Stampando il foglio non potrai più riprendere la stampa di ${replaces}.`}</p>
          </Unfold>
          {!empty && settings && choices && media && (
            <Receipt
              sheets={sheetSummary(settings, choices, composition.sheets.map((_, i) => i + 1)).sheets}
              media={media}
              how={how}
              ink={inkEstimate(settings, choices, count, { black: level("black"), color: level("color") })}
            />
          )}
          <PrinterWarning warning={wait ? null : notice} />
          <button type="button" className={printButton} disabled={!!problem} title={blocked} onClick={onPrint}>
            <Printer size={16} strokeWidth={2} aria-hidden="true" />
            {buttonLabel(count, empty, twoSided, settings?.copies ?? 1)}
          </button>
        </div>
      </div>
    </aside>
  );
}

const sheetContent = cx(panelContent, css({ "&[hidden]": { display: "none" } }));
const title = css({ m: 0, mt: "4px", mb: "6px", fontSize: "18px", fontWeight: "demibold", letterSpacing: "-0.005em", lineHeight: 1.4 });
