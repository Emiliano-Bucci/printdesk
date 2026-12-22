import { defineConfig, devices } from "@playwright/test";

// Prove e2e dell'interfaccia con il finto backend (src/e2e/mockBackend.ts).
// WebKit è il motore più vicino a WKWebView, che Tauri usa su Mac.
// Un'altra porta con E2E_PORT: due worktree provano insieme senza aspettarsi
const PORT = Number(process.env.E2E_PORT ?? 1430);
// Il build dell'app, servito con la sua CSP (e2e/csp.spec.ts)
const CSP_PORT = PORT + 1;
const CSP_DIST = "node_modules/.cache/e2e-csp";
const CSP_SPEC = /csp\.spec\.ts$/;
// Il confronto con il design (e2e/design) solo su Chromium, il motore con cui
// si esportano gli artboard (design.export e design.diff di .claude/flow.json)
const DESIGN_SPECS = /e2e[\\/]design[\\/]/;
const engines = {
  webkit: { ...devices["Desktop Safari"], viewport: { width: 1120, height: 720 }, deviceScaleFactor: 1 },
  chromium: { ...devices["Desktop Chrome"], viewport: { width: 1120, height: 720 }, deviceScaleFactor: 1 },
};

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  timeout: 30_000,
  expect: {
    timeout: 5_000,
    toHaveScreenshot: { maxDiffPixels: 0, animations: "disabled", caret: "hide" },
  },
  // Per sistema e motore: i font si disegnano diversi su Linux e tra macOS
  // diversi, i riferimenti nel repo sono di macOS (darwin)
  snapshotPathTemplate: "{testDir}/__screenshots__/{platform}/{projectName}/{testFilePath}/{arg}{ext}",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Come la finestra dell'app (tauri.conf.json)
    viewport: { width: 1120, height: 720 },
    locale: "it-IT",
    timezoneId: "Europe/Rome",
    colorScheme: "light",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "webkit", testIgnore: [CSP_SPEC, DESIGN_SPECS], use: engines.webkit },
    { name: "chromium", testIgnore: CSP_SPEC, use: engines.chromium },
    { name: "csp-webkit", testMatch: CSP_SPEC, use: { ...engines.webkit, baseURL: `http://localhost:${CSP_PORT}` } },
    { name: "csp-chromium", testMatch: CSP_SPEC, use: { ...engines.chromium, baseURL: `http://localhost:${CSP_PORT}` } },
  ],
  webServer: [
    {
      command: `pnpm exec vite --mode e2e --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      // Sempre un build nuovo: la prova vale per il codice di adesso
      command: `pnpm exec vite build --outDir ${CSP_DIST} --emptyOutDir && pnpm exec vite preview --outDir ${CSP_DIST} --port ${CSP_PORT} --strictPort`,
      url: `http://localhost:${CSP_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
