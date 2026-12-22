// La riga sopra i pulsanti di una finestra: lo stato dell'alimentatore, un errore o perché ora non si parte.
import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { css } from "../../styled-system/css";

/** Ambra un avviso, rosso un blocco, null neutra */
export type Tone = "ambra" | "rosso" | null;

export interface Note {
  text: string;
  tone: Tone;
}

const NOTE_ICON = { ambra: TriangleAlert, rosso: CircleAlert } as const;

export function NoteRow({ note }: { note: Note }) {
  const Icon = note.tone ? NOTE_ICON[note.tone] : Info;
  return (
    <div data-tone={note.tone ?? undefined} role={note.tone === "rosso" ? "alert" : "status"} className={noteRow}>
      <Icon size={18} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0, color: note.tone === "rosso" ? "error" : note.tone === "ambra" ? "warning" : "muted" })} />
      <span data-selectable className={css({ fontSize: "13.5px", fontWeight: 500, lineHeight: 1.4 })}>
        {note.text}
      </span>
    </div>
  );
}

const noteRow = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  px: "14px",
  py: "10px",
  mb: "14px",
  borderRadius: "10px",
  border: "1px solid",
  bg: "zone",
  borderColor: "divider",
  "&[data-tone=ambra]": { bg: "band.ambra", borderColor: "band.ambraBorder" },
  "&[data-tone=rosso]": { bg: "band.rosso", borderColor: "band.rossoBorder" },
});
