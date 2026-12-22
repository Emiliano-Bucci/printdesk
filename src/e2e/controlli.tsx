// La pagina di prova degli stati dei controlli (T25): `/?controlli`, solo in
// modo e2e (src/main.tsx). Un esemplare di ogni controllo della tavola Stati
// (design/proposte-ux/cp/stati.html e stati-scuro.html), fatto con i
// componenti e gli stili veri dell'app, a riposo, scelto, acceso e spento; sopra,
// premuto e fuoco le prove li ottengono con il mouse e la tastiera.
// Ogni esemplare è l'elemento che prende il fuoco e disegna sfondo e bordo, con
// `data-controllo` e `data-stato` (e2e/aiuti/stati.ts). I controlli non fanno
// niente: gli stati restano quelli scritti qui. `tabIndex={0}` esplicito come
// nell'app: senza, WebKit su Mac salta pulsanti e caselle con Tab.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronDown, FolderOpen } from "lucide-react";
import { css, cx } from "../../styled-system/css";
import { NavItem } from "../components/Sidebar";
import { Segmented } from "../components/Segmented";
import {
  buttonDanger,
  buttonPrimary,
  buttonSecondary,
  checkbox,
  field,
  listRow,
  menuButton,
  switchKnob,
  switchTrack,
  textLink,
} from "../ui";

const nulla = () => {};

/** Mette `data-controllo` e `data-stato` sui pulsanti di un componente, scelti dal testo */
function Marca({ controllo, stati, children }: { controllo: string; stati: Record<string, string>; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    for (const b of ref.current?.querySelectorAll("button") ?? []) {
      const stato = stati[(b.textContent ?? "").trim()];
      if (!stato) continue;
      b.setAttribute("data-controllo", controllo);
      b.setAttribute("data-stato", stato);
    }
  });
  return (
    <div ref={ref} className={css({ display: "contents" })}>
      {children}
    </div>
  );
}

/** Una riga della pagina: il nome del controllo e i suoi esemplari */
function Riga({ nome, children }: { nome: string; children: ReactNode }) {
  return (
    <>
      <b className={css({ fontSize: "13.5px", alignSelf: "center" })}>{nome}</b>
      <div className={css({ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", minH: "44px" })}>{children}</div>
    </>
  );
}

const STAMPA = { "data-controllo": "principale" };
const MODIFICA = { "data-controllo": "secondario" };
const TESTO = { "data-controllo": "testo" };
const PERICOLO = { "data-controllo": "pericolo" };

export default function Controlli() {
  return (
    <div className={css({ minH: "100%", bg: "zone", p: "24px 32px", display: "flex", flexDirection: "column", gap: "16px" })}>
      <h1 className={css({ m: 0, fontSize: "24px", fontWeight: "semibold" })}>Controlli</h1>
      <div
        data-prova="controlli"
        className={css({
          bg: "card",
          borderRadius: "card",
          p: "20px 24px",
          display: "grid",
          gridTemplateColumns: "150px 1fr",
          gap: "8px 16px",
          alignItems: "center",
        })}
      >
        <Riga nome="Pulsante principale">
          <button type="button" tabIndex={0} className={buttonPrimary} {...STAMPA} data-stato="riposo" onClick={nulla}>
            Stampa
          </button>
          <button type="button" tabIndex={0} className={buttonPrimary} {...STAMPA} data-stato="spento" disabled>
            Stampa
          </button>
        </Riga>
        <Riga nome="Pulsante secondario">
          <button type="button" tabIndex={0} className={buttonSecondary} {...MODIFICA} data-stato="riposo" onClick={nulla}>
            Modifica
          </button>
          <button type="button" tabIndex={0} className={buttonSecondary} {...MODIFICA} data-stato="spento" disabled>
            Modifica
          </button>
        </Riga>
        <Riga nome="Pulsante di testo">
          {/* Il margine negativo del pulsante di testo non deve uscire dalla colonna */}
          <span className={css({ pl: "8px", display: "flex", gap: "24px" })}>
            <button type="button" tabIndex={0} className={textLink()} {...TESTO} data-stato="riposo" onClick={nulla}>
              Tutti i documenti
            </button>
            <button type="button" tabIndex={0} className={textLink()} {...TESTO} data-stato="spento" disabled>
              Tutti i documenti
            </button>
          </span>
        </Riga>
        <Riga nome="Pulsante di pericolo">
          <button type="button" tabIndex={0} className={buttonDanger} {...PERICOLO} data-stato="riposo" onClick={nulla}>
            Annulla
          </button>
          <button type="button" tabIndex={0} className={buttonDanger} {...PERICOLO} data-stato="spento" disabled>
            Annulla
          </button>
        </Riga>
        <Riga nome="Scelta a segmenti">
          <Marca controllo="segmento" stati={{ Colori: "scelto", "B/N": "riposo" }}>
            <Segmented
              label="Colore"
              hideLabel
              value="colori"
              onChange={nulla}
              options={[
                { value: "colori", label: "Colori" },
                { value: "bn", label: "B/N" },
              ]}
            />
          </Marca>
          <Marca controllo="segmento" stati={{ "B/N": "spento" }}>
            <Segmented
              label="Colore, spento"
              hideLabel
              value="colori"
              onChange={nulla}
              options={[
                { value: "colori", label: "Colori" },
                { value: "bn", label: "B/N", disabled: true },
              ]}
            />
          </Marca>
        </Riga>
        <Riga nome="Menu">
          {(["riposo", "scelto", "spento"] as const).map((stato) => (
            <button
              key={stato}
              type="button" tabIndex={0}
              className={menuButton}
              aria-haspopup="listbox"
              aria-expanded={stato === "scelto"}
              disabled={stato === "spento"}
              data-controllo="menu"
              data-stato={stato}
              onClick={nulla}
            >
              A4, comune
              <ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          ))}
        </Riga>
        <Riga nome="Interruttore">
          {(["riposo", "acceso", "spento"] as const).map((stato) => (
            <button
              key={stato}
              type="button" tabIndex={0}
              role="switch"
              aria-label={`Interruttore ${stato}`}
              aria-checked={stato === "acceso"}
              disabled={stato === "spento"}
              className={switchTrack}
              data-controllo="interruttore"
              data-stato={stato}
              onClick={nulla}
            >
              <span className={switchKnob} />
            </button>
          ))}
        </Riga>
        <Riga nome="Voce della barra">
          <div className={css({ bg: "prussian", borderRadius: "8px", p: "4px", display: "flex", gap: "4px" })}>
            <NavItem icon={FolderOpen} label="Documenti" onClick={nulla} data-controllo="voce" data-stato="riposo" />
            <NavItem icon={FolderOpen} label="Documenti" current onClick={nulla} data-controllo="voce" data-stato="scelto" />
            <NavItem icon={FolderOpen} label="Documenti" disabled onClick={nulla} data-controllo="voce" data-stato="spento" />
          </div>
        </Riga>
        <Riga nome="Riga di elenco">
          <div className={css({ display: "flex", gap: "12px" })}>
            {(["riposo", "scelto", "spento"] as const).map((stato) => (
              <div key={stato} className={css({ w: "150px", bg: "card", border: "1px solid", borderColor: "divider", borderRadius: "8px", p: "4px 0" })}>
                <button
                  type="button" tabIndex={0}
                  className={cx(listRow, css({ fontWeight: "semibold", fontSize: "13px" }))}
                  aria-current={stato === "scelto" ? "true" : undefined}
                  disabled={stato === "spento"}
                  data-controllo="riga"
                  data-stato={stato}
                  onClick={nulla}
                >
                  relazione.pdf
                </button>
              </div>
            ))}
          </div>
        </Riga>
        <Riga nome="Campo">
          {(["riposo", "errore", "spento"] as const).map((stato) => (
            <input
              key={stato}
              aria-label={`Indirizzo, ${stato}`}
              defaultValue="192.168.1.20"
              aria-invalid={stato === "errore" ? true : undefined}
              disabled={stato === "spento"}
              className={cx(field, css({ w: "150px", minH: "36px", fontSize: "13.5px", fontVariantNumeric: "tabular-nums" }))}
              data-controllo="campo"
              data-stato={stato}
            />
          ))}
        </Riga>
        <Riga nome="Casella">
          {(["riposo", "acceso", "spento"] as const).map((stato) => (
            <label key={stato} className={css({ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" })}>
              <input
                type="checkbox"
                tabIndex={0}
                className={checkbox}
                checked={stato === "acceso"}
                disabled={stato === "spento"}
                onChange={nulla}
                data-controllo="casella"
                data-stato={stato}
              />
              Pagina 2
            </label>
          ))}
        </Riga>
      </div>

      {/* L'esemplare sbagliato, fuori dai controlli veri: sopra, premuto e a
          fuoco cambia solo il colore del testo. L'aiuto statiDeiControlli lo deve trovare */}
      <div className={css({ bg: "card", borderRadius: "card", p: "12px 24px" })}>
        <button
          type="button" tabIndex={0}
          data-prova="solo-testo"
          onClick={nulla}
          className={css({
            border: 0,
            bg: "transparent",
            p: "8px 0",
            fontSize: "14px",
            color: "text",
            "&:hover, &:active, &:focus-visible": { color: "ctl.ghostText", outlineStyle: "none" },
          })}
        >
          Cambia solo il testo
        </button>
      </div>
    </div>
  );
}
