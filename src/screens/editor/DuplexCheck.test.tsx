// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DuplexCheck, OVER_FRONT } from "./DuplexCheck";
import { LOAD_STEP, turnSteps } from "./TurnSheets";

const tried = { reverse: false, upsideDown: false };

function setup(blocked?: string) {
  const onSave = vi.fn();
  const onRetry = vi.fn();
  const onClose = vi.fn();
  render(<DuplexCheck tried={tried} onSave={onSave} onRetry={onRetry} onClose={onClose} blocked={blocked} />);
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
    click("No, è capovolto");
    click("Salva");
    expect(onSave).toHaveBeenCalledWith({ reverse: true, upsideDown: true });
  });

  it("con il 2 dritto è già a posto: niente ristampa", () => {
    const { click } = setup();
    click("2");
    click("Sì, è dritto");
    expect(screen.getByText("Perfetto: il fronte/retro di questa stampante è a posto.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Salva e ristampa la prova" })).toBeNull();
  });

  it("da correggere: salva e ristampa con le risposte", () => {
    const { onRetry, click } = setup();
    click("2");
    click("No, è capovolto");
    click("Salva e ristampa la prova");
    expect(onRetry).toHaveBeenCalledWith({ reverse: false, upsideDown: true });
  });

  it("retro sopra il fronte: rimanda al passo dei fogli, non salva, ristampa la stessa prova", () => {
    const { onSave, onRetry, click } = setup();
    click("Non c'è un numero dietro: è stampato sopra il fronte");
    expect(screen.getByText(OVER_FRONT)).toBeTruthy();
    expect(OVER_FRONT).toMatch(/lato bianco in alto/);
    // La domanda sulla freccia non ha senso: il retro non c'è
    expect(screen.queryByRole("group", { name: "La sua freccia punta in alto, come quella dell'1?" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
    click("Ristampa la prova");
    expect(onRetry).toHaveBeenCalledWith(null);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("durante una scansione non si ristampa, ma si salva", () => {
    const { onSave, onRetry, click } = setup("Non durante una scansione");
    click("2");
    click("No, è capovolto");
    const again = screen.getByRole("button", { name: "Salva e ristampa la prova" }) as HTMLButtonElement;
    expect(again.disabled).toBe(true);
    expect(again.title).toBe("Non durante una scansione");
    click("Salva");
    expect(onSave).toHaveBeenCalledWith({ reverse: false, upsideDown: true });
    click("Non c'è un numero dietro: è stampato sopra il fronte");
    const reprint = screen.getByRole("button", { name: "Ristampa la prova" }) as HTMLButtonElement;
    expect(reprint.disabled).toBe(true);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("il passo citato è quello dei fogli da rimettere", () => {
    expect(turnSteps(1)[2]).toBe(LOAD_STEP);
    expect(OVER_FRONT).toContain(`al passo 3: «${LOAD_STEP}»`);
  });

  it("la terza risposta si toglie e si torna alle domande", () => {
    const { click } = setup();
    click("Non c'è un numero dietro: è stampato sopra il fronte");
    click("Non c'è un numero dietro: è stampato sopra il fronte");
    expect(screen.getByRole("group", { name: "La sua freccia punta in alto, come quella dell'1?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Salva" })).toBeTruthy();
  });
});
