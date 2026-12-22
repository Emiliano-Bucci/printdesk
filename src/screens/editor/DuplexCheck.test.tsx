// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DuplexCheck, OVER_FRONT } from "./DuplexCheck";
import { LOAD_STEP, turnSteps } from "./TurnSheets";

const tried = { reverse: false, upsideDown: false };

function setup(blocked?: string, saved = tried) {
  const onSave = vi.fn();
  const onRetry = vi.fn();
  const onClose = vi.fn();
  render(<DuplexCheck tried={tried} saved={saved} onSave={onSave} onRetry={onRetry} onClose={onClose} blocked={blocked} />);
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  return { onSave, onRetry, onClose, click };
}

afterEach(cleanup);

describe("DuplexCheck", () => {
  it("salva solo dopo le due risposte", () => {
    const { onSave, click } = setup();
    const save = screen.getByRole("button", { name: "Salva" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    click("4");
    expect(save.disabled).toBe(true);
    click("No, è capovolta");
    click("Salva");
    expect(onSave).toHaveBeenCalledWith({ reverse: true, upsideDown: true });
  });

  it("con il 2 dritto è già a posto, e lo dice", () => {
    const { click } = setup();
    click("2");
    click("Sì, è dritta");
    expect(screen.getByText("Perfetto: il fronte/retro di questa stampante è a posto.")).toBeTruthy();
  });

  it("la prova ristampata esce bene ma non è salvata: lo dice, e Salva registra quella provata", () => {
    const { onSave, click } = setup(undefined, { reverse: true, upsideDown: false });
    click("2");
    click("Sì, è dritta");
    expect(screen.getByText("Ora esce bene: premi Salva per usarlo nelle prossime stampe.")).toBeTruthy();
    expect(screen.queryByText(/^Perfetto/)).toBeNull();
    click("Salva");
    expect(onSave).toHaveBeenCalledWith(tried);
  });

  it("da correggere: ristampa con le risposte, senza salvarle", () => {
    const { onSave, onRetry, click } = setup();
    click("2");
    click("No, è capovolta");
    click("Ristampa la prova");
    expect(onRetry).toHaveBeenCalledWith({ reverse: false, upsideDown: true });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("retro sopra il fronte: rimanda al passo dei fogli, non salva, ristampa la stessa prova", () => {
    const { onSave, onRetry, click } = setup();
    click("Nessuno");
    expect(screen.getByText(OVER_FRONT)).toBeTruthy();
    expect(OVER_FRONT).toMatch(/lato bianco in alto/);
    // La domanda sulla freccia non ha senso: il retro non c'è
    expect((screen.getByRole("button", { name: "Sì, è dritta" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Salva" }) as HTMLButtonElement).disabled).toBe(true);
    click("Ristampa la prova");
    expect(onRetry).toHaveBeenCalledWith(null);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("durante una scansione non si ristampa, ma si salva", () => {
    const { onSave, onRetry, click } = setup("Non durante una scansione");
    click("2");
    click("No, è capovolta");
    const again = screen.getByRole("button", { name: "Ristampa la prova" }) as HTMLButtonElement;
    expect(again.disabled).toBe(true);
    expect(again.title).toBe("Non durante una scansione");
    click("Salva");
    expect(onSave).toHaveBeenCalledWith({ reverse: false, upsideDown: true });
    click("Nessuno");
    const reprint = screen.getByRole("button", { name: "Ristampa la prova" }) as HTMLButtonElement;
    expect(reprint.disabled).toBe(true);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("il passo citato è quello dei fogli da rimettere", () => {
    expect(turnSteps(1)[2]).toBe(LOAD_STEP);
    expect(OVER_FRONT).toContain(`al passo 3: «${LOAD_STEP}»`);
  });

  it("da «Nessuno» si cambia risposta e la freccia si chiede di nuovo, per il numero scelto", () => {
    const { onSave, click } = setup();
    click("Nessuno");
    click("4");
    expect(screen.getByRole("group", { name: "La freccia del 4 punta in alto, come quella dell'1?" })).toBeTruthy();
    click("Sì, è dritta");
    click("Salva");
    expect(onSave).toHaveBeenCalledWith({ reverse: true, upsideDown: false });
  });

  it("prima di rispondere si può ristampare la stessa prova", () => {
    const { onRetry, click } = setup();
    click("Ristampa la prova");
    expect(onRetry).toHaveBeenCalledWith(null);
  });

  it("conta le risposte per il pannello: con «Nessuno» ne basta una", () => {
    const onAnswers = vi.fn();
    render(<DuplexCheck tried={tried} saved={tried} onSave={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} onAnswers={onAnswers} />);
    expect(onAnswers).toHaveBeenLastCalledWith({ given: 0, of: 2 });
    fireEvent.click(screen.getByRole("button", { name: "2" }));
    expect(onAnswers).toHaveBeenLastCalledWith({ given: 1, of: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Nessuno" }));
    expect(onAnswers).toHaveBeenLastCalledWith({ given: 1, of: 1 });
  });
});
