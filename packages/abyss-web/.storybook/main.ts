import type { StorybookConfig } from "storybook-solidjs-vite";
import { mergeConfig } from "vite";
import { componentConfig } from "../vite.shared.ts";

export default {
  stories: ["../src/**/*.stories.@(ts|tsx)"],
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y"],
  framework: {
    name: "storybook-solidjs-vite",
    options: { builder: { viteConfigPath: ".storybook/vite.config.ts" } },
  },
  // Storybook only forwards build.target from viteConfigPath, not build.cssTarget.
  viteFinal: (config) => mergeConfig(config, componentConfig),
  core: { disableTelemetry: true },
} satisfies StorybookConfig;
