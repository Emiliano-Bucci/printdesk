import { describe, expect, it } from "vitest";
import { MAX_NAME_BYTES, isValidDocumentName } from "./documents";
import { croppedName } from "./useArchive";

const file = (name: string) => new File(["x"], name);

describe("croppedName", () => {
  it("toglie l'estensione e aggiunge ritagliato", () => {
    expect(croppedName([file("relazione.pdf")])).toBe("relazione ritagliato");
    expect(croppedName([file("foto.vacanze.jpeg")])).toBe("foto.vacanze ritagliato");
  });

  it("toglie i caratteri che un nome di file non può avere", () => {
    expect(croppedName([file("a:b*c?.pdf")])).toBe("a b c ritagliato");
    expect(croppedName([file("...")])).toBe("Documento ritagliato");
  });

  it("resta un nome valido anche da un nome lunghissimo", () => {
    const name = croppedName([file(`${"è".repeat(200)}.pdf`)]);
    expect(name.endsWith(" ritagliato")).toBe(true);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(MAX_NAME_BYTES);
    expect(isValidDocumentName(name)).toBe(true);
  });
});
