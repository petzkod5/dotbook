import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:18739",
    viewport: { width: 1440, height: 960 },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "uv run --locked python ../tests/serve_ui.py",
    url: "http://127.0.0.1:18739/api/health",
    timeout: 60000,
    gracefulShutdown: { signal: "SIGINT", timeout: 5000 },
  },
});
