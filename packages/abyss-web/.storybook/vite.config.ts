import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";

// Compile components without starting the SSG app or copying its OpenAPI asset.
export default defineConfig({
  plugins: [solid()],
  publicDir: false,
  envDir: false,
});
