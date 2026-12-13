import { defineConfig } from "vite";

export const componentConfig = defineConfig({
  // Elmethis ships Solid JSX, but its nested CommonJS validator needs Vite's ESM interop.
  optimizeDeps: {
    include: ["@elmethis/solid > @a2ui/web_core > validate-color"],
  },
  // Keep light-dark() responsive to the component's color-scheme, not the OS preference.
  build: { cssTarget: ["chrome123", "firefox120", "safari17.5"] },
});
