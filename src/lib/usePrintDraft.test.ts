import { describe, expect, it } from "vitest";
import { formatBytes } from "./usePrintDraft";

describe("formatBytes", () => {
  it("usa KB sotto il mega e MB con la virgola sopra", () => {
    expect(formatBytes(200)).toBe("1 KB");
    expect(formatBytes(420 * 1024)).toBe("420 KB");
    expect(formatBytes(3.2 * 1024 * 1024)).toBe("3,2 MB");
  });
});
