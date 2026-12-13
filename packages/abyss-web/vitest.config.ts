import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [solid()],
  resolve: { conditions: ["development", "browser", "solid", "module"] },
  // Transform Elmethis's tokens.css through Vite rather than Node's ESM loader.
  test: { server: { deps: { inline: ["@elmethis/core"] } } },
});
