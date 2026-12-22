import { describe, expect, it } from "vitest";
import { maintenanceProgress, minutesLeft } from "./maintenanceTime";

describe("minutesLeft", () => {
  it("arrotonda in su, e non scende sotto un minuto", () => {
    expect(minutesLeft(150_000, 0)).toBe("3 minuti");
    expect(minutesLeft(120_000, 0)).toBe("2 minuti");
    expect(minutesLeft(60_000, 0)).toBe("un minuto");
    expect(minutesLeft(0, 10_000)).toBe("un minuto");
  });
});

describe("maintenanceProgress", () => {
  it("va da 0 a 1 a scatti del 5%", () => {
    expect(maintenanceProgress(0, 100_000, 0)).toBe(0);
    expect(maintenanceProgress(0, 100_000, 9_900)).toBe(0.05);
    expect(maintenanceProgress(0, 100_000, 50_000)).toBe(0.5);
  });

  it("resta tra 0 e 1 fuori dall'intervallo, e senza durata è finita", () => {
    expect(maintenanceProgress(10, 100, 0)).toBe(0);
    expect(maintenanceProgress(0, 100, 500)).toBe(1);
    expect(maintenanceProgress(5, 5, 5)).toBe(1);
  });
});
