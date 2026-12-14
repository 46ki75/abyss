import { createJSXDecorator, type Preview } from "storybook-solidjs-vite";
import "@elmethis/core/tokens.css";
import "../src/style.css";

export default {
  parameters: { layout: "fullscreen" },
  decorators: [
    createJSXDecorator((Story, { parameters, viewMode }) => (
      <div
        class={["home", !parameters.fullWidth && "home-content"]}
        style={{ "min-height": viewMode === "docs" ? "auto" : undefined }}
      >
        <Story />
      </div>
    )),
  ],
} satisfies Preview;
