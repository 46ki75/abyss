import solid from "@solidjs/vite-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineProject } from "vitest/config";
import { componentConfig } from "./vite.shared.ts";

// Use this package's Vitest types, not the Node API's global Vite augmentation.
export default defineProject({
  ...componentConfig,
  plugins: [solid()],
  publicDir: false,
  envDir: false,
  test: {
    include: ["src/**/*.browser.test.tsx"],
    setupFiles: ["./tests/setup.ts"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
      screenshotFailures: false,
      traceView: false,
    },
  },
});
