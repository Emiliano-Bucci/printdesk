// Il foglio si sta lasciando e il salvataggio non riesce: si resta, si riprova o si perdono le ultime modifiche.
import { useId, useRef, useState } from "react";
import { css, cx } from "../../../styled-system/css";
import { DialogBox } from "../../components/Reveal";
import { useDialogKeys } from "../../lib/useDialogKeys";
import { Spinner } from "../../ui";
import { dialogBoxRaw, dialogFoot, dialogGhost, dialogHead, dialogPrimary, dialogSecondary, dialogText, dialogTitle } from "./dialog";

export function UnsavedQuestion({
  reason,
  onStay,
  onRetry,
  onLeave,
}: {
  reason: string | null;
  onStay: () => void;
  onRetry: () => Promise<void>;
  onLeave: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  useDialogKeys(box, onStay);
  return (
    <DialogBox ref={box} role="alertdialog" aria-labelledby={`${id}-titolo`} aria-describedby={`${id}-testo`} className={small}>
      <div className={dialogHead}>
        <h2 id={`${id}-titolo`} className={dialogTitle}>
          Il foglio non è salvato
        </h2>
        <p id={`${id}-testo`} className={cx(dialogText, css({ m: 0, mt: "4px" }))}>
          {reason} Se lo chiudi così, perdi le ultime modifiche.
        </p>
      </div>
      <div className={dialogFoot}>
        <button type="button" className={cx(dialogGhost, css({ mr: "auto" }))} onClick={onLeave}>
          Chiudi senza salvare
        </button>
        <button type="button" className={dialogSecondary} onClick={onStay}>
          Resta sul foglio
        </button>
        <button
          type="button"
          className={dialogPrimary}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onRetry().finally(() => setBusy(false));
          }}
        >
          {busy && <Spinner size={16} />}
          Riprova
        </button>
      </div>
    </DialogBox>
  );
}

const small = css(dialogBoxRaw, { w: "520px" });
