// Il rapporto di contrasto WCAG 2.2 fra un testo e il suo fondo (T25), con i
// colori come li dà il browser e i fondi trasparenti composti fino al primo
// opaco. `rapporto(testo, fondi)`: i fondi vanno dal più vicino al testo verso
// la pagina; quelli sotto il primo opaco non contano; se nessuno è opaco,
// sotto c'è il bianco.
import { describe, expect, it } from "vitest";
import { rapporto } from "./contrasto";

describe("contrasto: rapporto WCAG", () => {
  it("contrasto: rapporto WCAG, nero su bianco è 21 e un colore su sé stesso è 1", () => {
    expect(rapporto("#000000", ["#FFFFFF"])).toBeCloseTo(21, 2);
    expect(rapporto("#FFFFFF", ["#000000"])).toBeCloseTo(21, 2);
    expect(rapporto("#3C5DDE", ["#3C5DDE"])).toBeCloseTo(1, 5);
  });

  it("contrasto: rapporto WCAG, i valori noti delle soglie", () => {
    // #767676 è il grigio più chiaro che passa 4,5:1 sul bianco, #777777 no
    expect(rapporto("#767676", ["#FFFFFF"])).toBeCloseTo(4.54, 2);
    expect(rapporto("#777777", ["#FFFFFF"])).toBeCloseTo(4.48, 2);
    // Testo e fondo scambiati danno lo stesso rapporto
    expect(rapporto("#FFFFFF", ["#767676"])).toBeCloseTo(4.54, 2);
  });

  it("contrasto: rapporto WCAG, i formati dei colori calcolati dal browser", () => {
    for (const grigio of ["#767676", "rgb(118, 118, 118)", "rgba(118, 118, 118, 1)", "rgb(118 118 118)", "color(srgb 0.462745 0.462745 0.462745)"]) {
      expect(rapporto(grigio, ["#FFFFFF"]), grigio).toBeCloseTo(4.54, 2);
    }
    expect(rapporto("#000", ["#FFF"]), "esadecimale corto").toBeCloseTo(21, 2);
    expect(rapporto("rgb(0, 0, 0)", ["rgb(255 255 255 / 1)"]), "rgb con la barra").toBeCloseTo(21, 2);
  });

  it("contrasto: rapporto WCAG, i fondi trasparenti si compongono fino al primo opaco", () => {
    // Bianco al 50% sul nero: un grigio a metà (sRGB 0,5), nero sopra ≈ 5,28
    expect(rapporto("#000000", ["rgba(255, 255, 255, 0.5)", "#000000"])).toBeCloseTo(5.28, 1);
    // Lo stesso in color(srgb … / a), come lo scrive WebKit
    expect(rapporto("#000000", ["color(srgb 1 1 1 / 0.5)", "rgb(0, 0, 0)"])).toBeCloseTo(5.28, 1);
    // Due veli: nero al 50% sopra bianco al 50% sopra il nero = grigio a un quarto
    const dueVeli = rapporto("#FFFFFF", ["rgba(0, 0, 0, 0.5)", "rgba(255, 255, 255, 0.5)", "#000000"]);
    expect(dueVeli).toBeCloseTo(rapporto("#FFFFFF", ["rgb(64, 64, 64)"]), 1);
    // Il segmento sopra della tavola Stati: bianco al 55% sul grigio #E9EAEE = #F5F6F7
    expect(rapporto("#212328", ["rgba(255, 255, 255, 0.55)", "#E9EAEE"])).toBeCloseTo(rapporto("#212328", ["#F5F6F7"]), 1);
  });

  it("contrasto: rapporto WCAG, sotto il primo opaco non si guarda e senza opachi c'è il bianco", () => {
    // Il nero sotto il bianco opaco non conta
    expect(rapporto("#000000", ["rgba(0, 0, 0, 0)", "#FFFFFF", "#000000"])).toBeCloseTo(21, 2);
    // I fondi del tutto trasparenti si saltano
    expect(rapporto("#FFFFFF", ["transparent", "rgba(0, 0, 0, 0)", "#000000"])).toBeCloseTo(21, 2);
    // Nessun fondo opaco: sotto c'è il bianco
    expect(rapporto("#000000", ["rgba(0, 0, 0, 0)"])).toBeCloseTo(21, 2);
    expect(rapporto("#000000", [])).toBeCloseTo(21, 2);
  });

  it("contrasto: rapporto WCAG, un testo trasparente si compone sul suo fondo", () => {
    // Nero al 50% sul bianco = grigio a metà, contro il bianco ≈ 3,98
    expect(rapporto("rgba(0, 0, 0, 0.5)", ["#FFFFFF"])).toBeCloseTo(3.98, 1);
    // Sul fondo composto, non su quello più vicino
    expect(rapporto("rgba(255, 255, 255, 0.5)", ["rgba(0, 0, 0, 0)", "#000000"])).toBeCloseTo(5.28, 1);
  });
});
