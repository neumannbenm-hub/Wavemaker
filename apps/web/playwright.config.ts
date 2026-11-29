import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the local Supabase stack (supabase start) with
 * the sample seed, the built web app and the worker.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  use: { baseURL: "http://127.0.0.1:3000", trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /(field|hotel-staff)\.spec\.ts/ },
    // Phones: a mid-range Android, and an iPhone-sized screen (Chromium engine; Safari isn't installed here).
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /(field|hotel-staff)\.spec\.ts/ },
    { name: "iphone", use: { ...devices["iPhone 14"], browserName: "chromium", defaultBrowserType: "chromium" }, testMatch: /hotel-staff\.spec\.ts/ },
  ],
  webServer: [
    {
      command: "pnpm start",
      url: "http://127.0.0.1:3000/login",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "pnpm --filter @bg/worker start",
      url: "http://127.0.0.1:8080/health",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
        PORT: "8080",
        // Test-only values so the Twilio webhook signature check can be exercised. Not real credentials.
        TWILIO_AUTH_TOKEN: "test-token-not-real",
        WORKER_PUBLIC_URL: "http://127.0.0.1:8080",
        PUBLIC_APP_URL: "http://127.0.0.1:3000",
      },
    },
  ],
});
