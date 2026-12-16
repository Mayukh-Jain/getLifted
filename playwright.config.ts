import fs from "node:fs";
import { defineConfig } from "@playwright/test";

const localChromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const useLocalChromeChannel = !process.env.CI && fs.existsSync(localChromePath);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "mobile-chromium",
      use: {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        ...(useLocalChromeChannel ? { channel: "chrome" as const } : {}),
      },
    },
  ],
  webServer: [
    {
      command: "python scripts/e2e_server.py",
      url: "http://127.0.0.1:8100/health",
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: "1",
        E2E_API_PORT: "8100",
        SUPABASE_JWT_SECRET:
          process.env.SUPABASE_JWT_SECRET ||
          "e2e-test-supabase-jwt-secret-minimum-32-chars",
      },
    },
    {
      command: "npm --prefix web run dev -- --port 4173 --host 127.0.0.1",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        VITE_API_URL: "http://127.0.0.1:8100",
        VITE_SUPABASE_URL: "http://127.0.0.1:8100",
        VITE_SUPABASE_ANON_KEY: "e2e-anon-key",
      },
    },
  ],
});
