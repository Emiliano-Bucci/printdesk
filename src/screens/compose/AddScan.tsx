// Una scansione da mettere sul foglio (componi/aggiungi-scansione.html e aggiungi-scansione-fatta.html): si sceglie da
// dove, si scansiona, si guarda com'è venuta e si mette sul foglio, ritagliata ai bordi.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, RotateCcw, ScanLine } from "lucide-react";
import { css, cx } from "../../../styled-system/css";
import { asCommandError, type ScanSource } from "../../api";
import { NoteRow, type Note } from "../../components/NoteRow";
import { DialogBox, Unfold } from "../../components/Reveal";
import { Segmented } from "../../components/Segmented";
import { measureMm, type Rect, type Size } from "../../lib/crop";
import { readImageDpi } from "../../lib/imageSize";
import { CROP_DPI, openDocument, withJpegDpi, type FileDocument } from "../../lib/pages";
import { FEEDER_TONE, feederHint, inputFor, progressText, scanErrorNotice, scanErrorText, scanName } from "../../lib/scan";
import { readEntry, type ArchiveState } from "../../lib/useArchive";
import type { PlaceHow } from "../../lib/useComposition";
import { copyScanSettings } from "../../lib/useCopy";
import { useCrop, type CropView } from "../../lib/useCrop";
import { useDialogKeys } from "../../lib/useDialogKeys";
import { useFeederStatus } from "../../lib/useFeederStatus";
import type { ScannerState } from "../../lib/useScanner";
import { plural } from "../../lib/words";
import { switchKnob, switchTrack } from "../../ui";
import { Sweep } from "../editor/panels/ScanPanel";
import { dialogBoxRaw, dialogFoot, dialogGhost, dialogHead, dialogPrimary, dialogSecondary, dialogText, dialogTitle } from "./dialog";

const MM_PER_INCH = 25.4;
/** Il vetro disegnato */
const GLASS: Size = { width: 198, height: 272 };
/** Quanto resta sotto il ritaglio perché la sua misura ci stia */
const TAG_ROOM = 36;

/** Quello che è arrivato dallo scanner */
interface Scanned {
  source: ScanSource;
  /** Un JPEG per pagina */
  files: File[];
  /** La prima pagina, da guardare */
  first: FileDocument;
  dpi: number;
}

const pageName = (i: number, n: number) => (n === 1 ? "Scansione.jpg" : `Scansione, pagina ${i + 1}.jpg`);

export function AddScan({
  scanner,
  blocked,
  sheet,
  sheetsLeft,
  room,
  refuses,
  savePages,
  onCancel,
  onPlace,
}: {
  scanner: ScannerState;
  /** Perché ora lo scanner non può partire: una stampa, o un'altra scansione */
  blocked?: string;
  /** Il numero del foglio su cui va */
  sheet: number;
  /** Quante pagine ci stanno ancora mettendone una per foglio */
  sheetsLeft: number;
  /** Lo spazio di stampa, in millimetri */
  room: Size;
  /** Perché queste pagine non entrerebbero sul foglio; null se vanno bene */
  refuses: (files: readonly File[]) => string | null;
  savePages: ArchiveState["savePages"];
  onCancel: () => void;
  onPlace: (files: File[], how: PlaceHow) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const ids = useId();
  const [source, setSource] = useState<ScanSource>("platen");
  const [color, setColor] = useState(true);
  const [cut, setCut] = useState(true);
  const [keep, setKeep] = useState(false);
  const [how, setHow] = useState<PlaceHow>("together");
  const [scanned, setScanned] = useState<Scanned | null>(null);
  /** La scansione e la lettura delle sue pagine */
  const [scanning, setScanning] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [problem, setProblem] = useState<Note | null>(null);

  const { ensureLoaded, caps, target, finding, phase, cancelling } = scanner;
  useEffect(() => ensureLoaded(), [ensureLoaded]);
  const hasFeeder = !caps || caps.adf;
  useEffect(() => {
    if (!hasFeeder) setSource("platen");
  }, [hasFeeder]);
  const feeder = source === "feeder";
  const adf = useFeederStatus(target, feeder && !!caps?.adf && !scanning && !scanned && phase === null);
  const crop = useCrop(scanned?.first ?? null, scanned ? 1 : null, 0);

  // Chiusa la finestra la scansione si ferma, e quello che è arrivato si chiude
  const alive = useRef(false);
  const working = useRef(false);
  const opened = useRef<FileDocument | null>(null);
  /** Questa scansione è già in Documenti: riprovando non si salva due volte */
  const kept = useRef(false);
  const { cancel, scanTemp } = scanner;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (working.current) cancel();
      opened.current?.release();
      opened.current = null;
    };
  }, [cancel]);

  // Quella di prima resta finché non ne arriva una nuova: annullare o un errore non la buttano
  const scan = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    setScanning(true);
    setProblem(null);
    try {
      const { entry, incomplete } = await scanTemp(copyScanSettings({ source, color }, caps));
      const read = await readEntry(entry.id);
      if (!alive.current) return;
      if (typeof read === "string") return setProblem({ text: read, tone: "rosso" });
      // La misura vera viene dalla densità scritta nel JPEG: se manca, è quella chiesta allo scanner
      const files = await Promise.all(
        read.files.map(async (f, i) => {
          const jpeg = (await readImageDpi(f)) ? f : await withJpegDpi(f, entry.resolution);
          return new File([jpeg], pageName(i, read.files.length), { type: "image/jpeg" });
        }),
      );
      const first = await openDocument(files[0]);
      if (!alive.current) return first.release();
      opened.current?.release();
      opened.current = first;
      kept.current = false;
      setScanned({ source, files, first, dpi: entry.resolution });
      if (incomplete) {
        const arrived = files.length === 1 ? "È arrivata 1 pagina" : `Sono arrivate ${files.length} pagine`;
        setProblem({ text: `${arrived}, poi lo scanner si è fermato: ${incomplete.reason.replace(/[.\s]+$/, "")}.`, tone: "ambra" });
      }
    } catch (e) {
      const error = asCommandError(e);
      const text = scanErrorText(error);
      if (alive.current && text !== null) setProblem({ text, tone: scanErrorNotice(error)?.tone ?? "rosso" });
    } finally {
      working.current = false;
      if (alive.current) setScanning(false);
    }
  }, [scanTemp, source, color, caps]);

  const glass = scanned?.source === "platen";
  const searching = !!scanned && (crop.phase === "loading" || crop.notice?.kind === "searching");
  const cutting = glass && cut && crop.found;
  const several = (scanned?.files.length ?? 0) > 1;
  const tooMany = several && how === "each" && scanned!.files.length > sheetsLeft;

  const place = async () => {
    if (!scanned || placing) return;
    setPlacing(true);
    setProblem(null);
    try {
      const files = cutting ? [await crop.crop(pageName(0, 1))] : scanned.files;
      // Prima di chiudere: rifiutate dopo, le pagine sarebbero da scansionare di nuovo
      const refused = refuses(files);
      if (refused && !keep) return setProblem({ text: `${refused} Con «Tieni in Documenti» la scansione non si perde.`, tone: "ambra" });
      if (keep && !kept.current) {
        const saved = await savePages(scanName(new Date()), cutting ? Math.round(crop.source?.dpi ?? CROP_DPI) : scanned.dpi, files);
        if (!alive.current) return;
        // Non si mette sul foglio: chi voleva tenerla può riprovare, o spegnere l'interruttore
        if (typeof saved === "string") return setProblem({ text: saved, tone: "rosso" });
        kept.current = true;
      }
      if (refused) return setProblem({ text: `${refused} La scansione è in Documenti.`, tone: "ambra" });
      if (alive.current) onPlace(files, several ? how : "together");
    } catch (e) {
      if (alive.current) setProblem({ text: `Non riesco a preparare la scansione: ${asCommandError(e).message.replace(/[.\s]+$/, "")}.`, tone: "rosso" });
    } finally {
      if (alive.current) setPlacing(false);
    }
  };

  // Durante la scansione Esc ferma lei, non chiude la finestra
  useDialogKeys(box, scanning ? cancel : placing ? () => {} : onCancel);
  // Il pulsante premuto sparisce o si spegne: il fuoco resta nella finestra
  const view = scanning ? "scanning" : scanned ? "done" : "choices";
  useLayoutEffect(() => {
    const el = box.current;
    const at = document.activeElement as HTMLButtonElement | null;
    if (el && (!el.contains(at) || at?.disabled)) el.focus({ preventScroll: true });
  }, [view, placing]);

  const lost = !target && !finding && !!scanner.loadError;
  const feederTone = view === "choices" && feeder && adf ? FEEDER_TONE[adf] : null;
  const wait = !scanning && blocked ? `${blocked}: la scansione può partire quando ha finito.` : null;
  const off = !target || !!wait || feederTone !== null;
  const note: Note | null =
    view === "scanning"
      ? null
      : (problem ??
        (tooMany
          ? { text: `Una per foglio ce ne stanno ancora ${sheetsLeft}: mettile insieme.`, tone: "ambra" }
          : wait
            ? { text: wait, tone: "ambra" }
            : view === "done"
              ? null
              : lost
                ? { text: "Non trovo lo scanner. Controlla che la stampante sia accesa e sul Wi‑Fi.", tone: "rosso" }
                : feeder
                  ? { text: feederHint(adf), tone: feederTone }
                  : null));

  const cutSwitch = (hint?: string) => (
    <Row
      last={!!hint}
      label={<span id={`${ids}-ritaglia`}>Ritaglia ai bordi</span>}
      hint={hint}
    >
      <Switch labelledBy={`${ids}-ritaglia`} on={hint ? cut : cut && (searching || crop.found)} disabled={!hint && !searching && !crop.found} onToggle={() => setCut(!cut)} />
    </Row>
  );

  return (
    <DialogBox ref={box} aria-labelledby={`${ids}-titolo`} className={dialog}>
      <div className={dialogHead}>
        <h2 id={`${ids}-titolo`} className={dialogTitle}>
          Aggiungi una scansione
        </h2>
        <span className={dialogText}>{`Finisce sul foglio ${sheet}, poi la sposti dove vuoi`}</span>
      </div>
      <div className={css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", gap: "28px", px: "24px", pt: "4px", pb: "18px" })}>
        <div className={scannerBody}>
          <div className={scannerGlass}>
            {view === "scanning" ? (
              <Sweep />
            ) : view === "done" ? (
              <Result crop={crop} cutting={cutting} pages={scanned!.files.length} />
            ) : (
              <>
                {!feeder && <span aria-hidden="true" className={corner} />}
                <span className={placeHint}>
                  {feeder ? "Metti i fogli nell'alimentatore a faccia in su, fino a 35" : "Appoggia il foglio a faccia in giù, contro l'angolo"}
                </span>
              </>
            )}
          </div>
        </div>
        <div className={css({ flex: 1, minW: 0, display: "flex", flexDirection: "column" })}>
          {view === "choices" && (
            <>
              {hasFeeder && (
                <Row label="Da dove">
                  <Segmented
                    label="Da dove"
                    hideLabel
                    inline
                    value={source}
                    onChange={(s) => {
                      setSource(s);
                      setProblem(null);
                    }}
                    options={[
                      { value: "platen", label: "Vetro", disabled: !!caps && !inputFor(caps, "platen") },
                      { value: "feeder", label: "Alimentatore" },
                    ]}
                  />
                </Row>
              )}
              <Row label="Colore" last={feeder}>
                <Segmented
                  label="Colore"
                  hideLabel
                  inline
                  value={color ? "color" : "gray"}
                  onChange={(v) => setColor(v === "color")}
                  options={[
                    { value: "color", label: "A colori" },
                    { value: "gray", label: "Grigi" },
                  ]}
                />
              </Row>
              {/* I fogli dell'alimentatore arrivano già interi, senza vetro attorno */}
              {!feeder && cutSwitch("Toglie il vetro vuoto attorno al foglio")}
            </>
          )}
          {view === "scanning" && (
            <Heading title="Scansione in corso" text={cancelling ? "Annullo…" : phase ? progressText(phase) : "Leggo le pagine…"} />
          )}
          {view === "done" && (
            <>
              <Heading done title="Scansione fatta" text={resultText({ crop, cut, searching, pages: scanned!.files.length, glass, room })} />
              {glass && cutSwitch()}
              {several && (
                <Row label="Come metterle">
                  <Segmented
                    label="Come metterle"
                    hideLabel
                    inline
                    value={how}
                    onChange={setHow}
                    options={[
                      { value: "together", label: "Insieme" },
                      { value: "each", label: "Una per foglio" },
                    ]}
                  />
                </Row>
              )}
              <Row last label={<span id={`${ids}-tieni`}>Tieni in Documenti</span>}>
                <Switch labelledBy={`${ids}-tieni`} on={keep} onToggle={() => setKeep(!keep)} />
              </Row>
            </>
          )}
          <div className={css({ mt: "auto" })}>
            <Unfold open={!!note}>{note && <NoteRow note={note} />}</Unfold>
          </div>
        </div>
      </div>
      <div className={dialogFoot}>
        {view === "scanning" ? (
          <button type="button" className={dialogSecondary} disabled={cancelling || !phase} onClick={cancel}>
            Ferma la scansione
          </button>
        ) : (
          <>
            {view === "done" && (
              <button type="button" className={cx(dialogGhost, css({ mr: "auto" }))} disabled={off || placing} onClick={() => void scan()}>
                <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
                Scansiona di nuovo
              </button>
            )}
            <button type="button" className={dialogSecondary} disabled={placing} onClick={onCancel}>
              Annulla
            </button>
            {view === "done" ? (
              <button type="button" className={dialogPrimary} disabled={placing || tooMany || (glass && cut && searching)} onClick={() => void place()}>
                Metti sul foglio
              </button>
            ) : lost ? (
              <button type="button" className={dialogPrimary} onClick={() => void scanner.reload()}>
                Cerca di nuovo
              </button>
            ) : (
              <button type="button" className={dialogPrimary} disabled={off} onClick={() => void scan()}>
                <ScanLine size={16} strokeWidth={2} aria-hidden="true" />
                Scansiona
              </button>
            )}
          </>
        )}
      </div>
    </DialogBox>
  );
}

/** Com'è andata, e come entra sul foglio */
function resultText({ crop, cut, searching, pages, glass, room }: { crop: CropView; cut: boolean; searching: boolean; pages: number; glass: boolean; room: Size }) {
  if (!glass) return pages === 1 ? "1 pagina, va sul foglio intera." : `${plural(pages, "pagina", "pagine")}: ognuna diventa un elemento.`;
  if (searching) return "Cerco i bordi del foglio…";
  if (!crop.found) return "Bordi non trovati: va sul foglio tutto il vetro.";
  if (!cut) return "Va sul foglio tutto il vetro.";
  const { rect, source } = crop;
  const mm = (px: number) => (source ? (px / source.dpi) * MM_PER_INCH : 0);
  const fits = !rect || (mm(rect.width) <= room.width && mm(rect.height) <= room.height);
  return fits ? "Bordi trovati: va sul foglio alla sua misura vera." : "Bordi trovati: è più grande dello spazio di stampa, la rimpicciolisco quanto basta.";
}

/** La pagina sul vetro, con il contorno di quello che va sul foglio e la sua misura */
function Result({ crop, cutting, pages }: { crop: CropView; cutting: boolean; pages: number }) {
  const { source } = crop;
  if (crop.phase === "failed") return <span className={placeHint}>Non riesco a mostrare questa pagina</span>;
  if (!source) return <Sweep />;
  const by = Math.min(GLASS.width / source.width, GLASS.height / source.height);
  const whole: Rect = { x: 0, y: 0, width: source.width, height: source.height };
  const rect = cutting && crop.rect ? crop.rect : whole;
  const { width, height } = measureMm(rect, source.dpi);
  const at = { left: rect.x * by, top: rect.y * by, width: rect.width * by, height: rect.height * by };
  const under = at.top + at.height + 12;
  return (
    <>
      <img src={source.url} alt="La scansione" draggable={false} className={css({ position: "absolute", left: 0, top: 0, borderRadius: "sheet" })} style={{ width: source.width * by, height: source.height * by }} />
      {/* Il rettangolo raddrizza la pagina: sulla pagina storta è girato al contrario */}
      <span aria-hidden="true" data-cut className={outline} style={{ ...at, transform: cutting && crop.geometry?.angle ? `rotate(${-crop.geometry.angle}deg)` : undefined }} />
      <span className={tag} style={{ left: Math.max(6, at.left + 6), top: Math.min(under, GLASS.height - TAG_ROOM + 6) }}>
        {pages > 1 ? plural(pages, "pagina", "pagine") : `${width} × ${height} mm`}
      </span>
    </>
  );
}

function Heading({ title, text, done = false }: { title: string; text: string; done?: boolean }) {
  return (
    <div role="status" className={css({ display: "flex", gap: "10px", alignItems: "flex-start", pb: "14px", borderBottom: "1px solid {colors.divider}" })}>
      {done && <Check size={18} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0, mt: "1px", color: "success" })} />}
      <span>
        <b className={css({ display: "block", fontSize: "14px", fontWeight: 700 })}>{title}</b>
        <span className={css({ fontSize: "13px", color: "muted" })}>{text}</span>
      </span>
    </div>
  );
}

function Row({ label, hint, last = false, children }: { label: ReactNode; hint?: string; last?: boolean; children: ReactNode }) {
  return (
    <div className={row} data-last={last || undefined}>
      <span>
        {label}
        {hint && <span className={css({ display: "block", fontSize: "12.5px", fontWeight: "normal", color: "muted" })}>{hint}</span>}
      </span>
      {children}
    </div>
  );
}

function Switch({ labelledBy, on, disabled, onToggle }: { labelledBy: string; on: boolean; disabled?: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="switch" tabIndex={0} aria-checked={on} aria-labelledby={labelledBy} disabled={disabled} onClick={onToggle} className={switchTrack}>
      <span className={switchKnob} />
    </button>
  );
}

const dialog = css(dialogBoxRaw, { w: "640px", minH: "476px" });
const row = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  minH: "48px",
  borderBottom: "1px solid {colors.rowDivider}",
  fontSize: "14px",
  fontWeight: "editor.row",
  "&[data-last]": { borderBottom: 0 },
});
// Lo scanner disegnato resta chiaro anche al buio, come la carta
const scannerBody = css({
  position: "relative",
  flexShrink: 0,
  w: "226px",
  h: "300px",
  p: "14px",
  borderRadius: "12px",
  bg: "compose.scanner",
  boxShadow: "inset 0 0 0 1px {colors.compose.lineHover}",
});
const scannerGlass = css({ position: "relative", h: "100%", borderRadius: "4px", bg: "compose.empty", boxShadow: "inset 0 0 0 1px {colors.compose.glassLine}" });
const corner = css({ position: "absolute", left: 0, top: 0, w: "112px", h: "152px", border: "1.5px dashed {colors.compose.place}", borderRadius: "2px" });
const placeHint = css({ position: "absolute", left: "12px", top: "166px", maxW: "180px", fontSize: "13px", lineHeight: 1.35, color: "compose.hint" });
const outline = css({ position: "absolute", boxShadow: "0 0 0 2px {colors.compose.select}", pointerEvents: "none" });
const tag = css({
  position: "absolute",
  px: "9px",
  py: "3px",
  borderRadius: "7px",
  bg: "compose.badge",
  color: "paper",
  fontSize: "12px",
  lineHeight: 1.4,
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
});
