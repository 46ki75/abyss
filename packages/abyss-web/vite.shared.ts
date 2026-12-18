import { defineConfig } from "vite";

export const componentConfig = defineConfig({
  // Keep light-dark() responsive to the component's color-scheme, not the OS preference.
  build: { cssTarget: ["chrome123", "firefox120", "safari17.5"] },
});
