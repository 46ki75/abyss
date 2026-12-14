import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["src/**/*.test.ts"] } },
      { test: { name: "integration", include: ["tests/**/*.test.ts"] } },
      {
        plugins: [solid()],
        resolve: { conditions: ["development", "browser", "solid", "module"] },
        test: {
          name: "component",
          environment: "happy-dom",
          // Avoid canceling pending Web Animations when happy-dom unmounts a list.
          environmentOptions: {
            happyDOM: {
              settings: { device: { prefersReducedMotion: "reduce" } },
            },
          },
          include: ["src/**/*.test.tsx"],
          exclude: ["**/*.browser.test.tsx"],
          setupFiles: ["./tests/setup.ts"],
          // Transform Elmethis's tokens.css through Vite rather than Node's ESM loader.
          server: { deps: { inline: ["@elmethis/core"] } },
        },
      },
    ],
  },
});
