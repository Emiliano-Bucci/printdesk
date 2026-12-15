import { describe, expect, it } from "vitest";
import { webPanelUrl } from "./webPanel";

describe("webPanelUrl", () => {
  it("IPv4 e nomi così come sono", () => {
    expect(webPanelUrl("192.168.1.20")).toBe("http://192.168.1.20/");
    expect(webPanelUrl("HP000000000001.local")).toBe("http://HP000000000001.local/");
  });

  it("IPv6 fra parentesi quadre, una volta sola", () => {
    expect(webPanelUrl("fd00::10")).toBe("http://[fd00::10]/");
    expect(webPanelUrl("[fd00::10]")).toBe("http://[fd00::10]/");
  });

  it("niente link per un fe80:: o un indirizzo con la zona", () => {
    expect(webPanelUrl("fe80::10")).toBeNull();
    expect(webPanelUrl("[FE80::10]")).toBeNull();
    expect(webPanelUrl("fe80::10%en0")).toBeNull();
  });
});
