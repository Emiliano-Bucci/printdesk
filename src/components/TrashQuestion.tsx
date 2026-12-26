// La domanda prima del Cestino, uguale in Documenti, nei Recenti e nel foglio aperto
import { Question } from "./Question";

export function TrashQuestion({
  name,
  it = "la",
  onCancel,
  onConfirm,
  from,
  className,
}: {
  /** Il documento per cui si chiede; null: chiusa */
  name: string | null;
  /** La stampa e la scansione, o il foglio */
  it?: "la" | "lo";
  onCancel: () => void;
  onConfirm: () => void;
  from?: "above" | "below";
  className: string;
}) {
  return (
    <Question
      open={name !== null}
      title="Spostare nel Cestino?"
      text={name ? `${name} va nel Cestino del Mac: ${it} recuperi da lì finché non lo svuoti.` : ""}
      confirm="Sposta nel Cestino"
      onCancel={onCancel}
      onConfirm={onConfirm}
      from={from}
      className={className}
    />
  );
}
