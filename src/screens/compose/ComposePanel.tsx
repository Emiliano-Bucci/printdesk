// Il pannello «Foglio e stampa» (componi/vuoto.html e stampa.html): la carta e il verso del foglio, le stesse righe
// del pannello Stampa dell'editor, e in fondo quanti fogli escono.
import { useState } from "react";
import { Printer } from "lucide-react";
import { css, cx } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import { Unfold } from "../../components/Reveal";
import { Segmented } from "../../components/Segmented";
import { setLandscape } from "../../lib/composition";
import type { Rect } from "../../lib/crop";
import { inkEstimate, sheetSummary } from "../../lib/printOptions";
import type { CapabilitiesState } from "../../lib/useCapabilities";
import type { CompositionState } from "../../lib/useComposition";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import type { PrintSettingsState } from "../../lib/usePrintSettings";
import { plural } from "../../lib/words";
import { panelBody, panelContent, panelFooter, Row, RowSwitch } from "../editor/panels/MoreOptions";
import { hintRow, panel, PanelTabs, printButton, tabId, tabPanelId } from "../editor/panels/PrintPanel";
import { ColorRow, CopiesRow, MarginsNews, marginsOf, MarginsRow, PaperRow, printerProblem, QualityRow, Receipt } from "../editor/panels/PrintRows";
import { ElementPanel } from "./ElementPanel";

/** Le schede, quando c'è un elemento scelto */
const TABS = ["Elemento", "Foglio e stampa"] as const;
type Tab = (typeof TABS)[number];

const BORDERLESS_FILLS = "Si stampa fino al bordo del foglio";
const EMPTY = "Metti qualcosa sul foglio per stamparlo.";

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
  state: { status, error },
  blocked,
  area,
  locked,
  onLock,
}: {
  work: CompositionState;
  caps: CapabilitiesState;
  borderlessLoading: boolean;
  print: PrintSettingsState;
  state: PrinterStatusState;
  blocked?: string;
  /** Dove la stampante arriva; null finché non si sa */
  area: Rect | null;
  /** Le proporzioni degli elementi sono bloccate */
  locked: boolean;
  onLock: (locked: boolean) => void;
}) {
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
  const problem = empty ? { hint: EMPTY, error: false } : printerProblem({ blocked, caps, print, borderlessLoading, printerDown: !status && !!error });

  const level = (kind: "black" | "color") => status?.markers.find((m) => m.kind === kind)?.level ?? null;
  const how = settings
    ? [settings.copies > 1 && `${settings.copies} copie`, settings.color ? "a colori" : "in bianco e nero", twoSided ? "fronte e retro" : "solo fronte"]
        .filter(Boolean)
        .join(", ")
    : "";

  return (
    <aside aria-label="Pannello" className={panel}>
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
            <Row roomy last label="Fronte e retro" labelId="duplex-label" help="In due giri: ti diciamo quando girare i fogli" helpId="duplex-help">
              <RowSwitch labelId="duplex-label" helpId="duplex-help" on={twoSided} disabled={!settings} onChange={(on) => change({ duplex: on })} />
            </Row>
          </Unfold>
        </div>

        <div className={panelFooter}>
          <div aria-live="polite">
            <Unfold open={!!problem}>
              <p className={hintRow} style={{ color: token.var(problem?.error ? "colors.error" : "colors.muted") }}>
                {problem?.hint}
              </p>
            </Unfold>
          </div>
          {!empty && settings && choices && media && (
            <Receipt
              sheets={sheetSummary(settings, choices, composition.sheets.map((_, i) => i + 1)).sheets}
              media={media}
              how={how}
              ink={inkEstimate(settings, choices, count, { black: level("black"), color: level("color") })}
            />
          )}
          <button type="button" className={printButton} disabled={!!problem} title={blocked}>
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
