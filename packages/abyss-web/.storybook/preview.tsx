import { createJSXDecorator, type Preview } from "storybook-solidjs-vite";
import "@elmethis/core/tokens.css";
import "../src/style.css";

export default {
  parameters: { layout: "fullscreen" },
  decorators: [
    createJSXDecorator((Story, { viewMode }) => (
      <div
        class="home"
        style={{ "min-height": viewMode === "story" ? "100svh" : "auto" }}
      >
        <Story />
      </div>
    )),
  ],
} satisfies Preview;
