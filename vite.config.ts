import { defineConfig } from "vite";
import { configDefaults, type UserConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
// @ts-expect-error type error without @types/node package
import { readFileSync } from "node:fs";
const host = process.env.TAURI_DEV_HOST;

// La CSP dell'app (tauri.conf.json), anche per `vite preview`: le prove e2e
// della CSP (e2e/csp.spec.ts) girano sul build servito così
const csp: string = JSON.parse(readFileSync(new URL("./src-tauri/tauri.conf.json", import.meta.url), "utf8")).app.security.csp;

const config: UserConfig = {
  plugins: [react()],

  // I worktree delle altre sessioni (.claude/worktrees) hanno i loro test;
  // e2e/ è di Playwright (pnpm test:e2e)
  test: { exclude: [...configDefaults.exclude, ".claude/**", "e2e/**"] },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
  preview: { headers: { "Content-Security-Policy": csp } },
};

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  // La modalità e2e sostituisce la parte Rust con un finto backend: mai in un build
  if (command === "build" && mode === "e2e") throw new Error("--mode e2e è solo per il server delle prove (pnpm test:e2e)");
  return config;
});
