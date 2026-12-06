import { defineConfig, devices } from "@playwright/test";

// Runs against a live stack: `docker compose up -d --wait` serves the web app on :3000, or set
// E2E_BASE_URL. Two projects, so layout and accessibility hold with and without motion.
const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "motion", use: { ...devices["Desktop Chrome"] } },
    { name: "reduced-motion", use: { ...devices["Desktop Chrome"], reducedMotion: "reduce" } },
  ],
});
