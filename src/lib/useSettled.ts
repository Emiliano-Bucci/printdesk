import { useRef } from "react";

/** Il valore com'era prima che cominciasse il gesto, finché dura (`busy`) */
export function useSettled<T>(value: T, busy: boolean): T {
  const kept = useRef(value);
  if (!busy) kept.current = value;
  return kept.current;
}
