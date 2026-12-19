import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import App from "./App";

vi.mock("./routes/EnglishPhrasePage", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

vi.mock("./routes/AnkiPage", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

test.each(["/english-phrase/", "/anki/"])(
  "shows a recovery message when the %s bundle cannot load",
  async (path) => {
    const url = location.href;
    try {
      history.replaceState(null, "", path);
      const view = render(() => <App />);
      expect((await view.findByRole("alert")).textContent).toContain(
        "Reload to try again",
      );
      expect(view.queryByRole("status")).toBeNull();
    } finally {
      history.replaceState(null, "", url);
    }
  },
);
