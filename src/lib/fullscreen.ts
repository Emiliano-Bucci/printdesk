// A schermo intero macOS toglie i pulsanti rosso/giallo/verde: lo spazio lasciato
// per loro si chiude. Lo dice `data-fullscreen` sulla pagina, e le misure stanno
// in panda.config.ts (--lights-top, --lights-left).
import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Si ascolta il ridimensionamento della finestra e non quello della pagina:
 * uscendo, la finestra resta «a schermo intero» fino alla fine dell'animazione,
 * e il suo evento arriva dopo, con la risposta giusta (tao, window_delegate.rs).
 * Se la finestra non risponde l'app parte lo stesso, con lo spazio dei pulsanti
 */
export async function followFullscreen() {
  let last = 0;
  const read = async () => {
    const mine = ++last;
    const on = await getCurrentWindow().isFullscreen();
    // Vale l'ultima domanda, non l'ultima risposta
    if (mine === last) document.documentElement.toggleAttribute("data-fullscreen", on);
  };
  const failed = (e: unknown) => console.error("is_fullscreen", e);
  try {
    await getCurrentWindow().onResized(() => void read().catch(failed));
    await read();
  } catch (e) {
    failed(e);
  }
}
