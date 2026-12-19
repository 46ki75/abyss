import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import App from "./App";

vi.mock("./routes/EnglishPhrasePage", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

test("shows a recovery message when the English phrase bundle cannot load", async () => {
  const url = location.href;
  try {
    history.replaceState(null, "", "/english-phrase/");
    const view = render(() => <App />);
    expect((await view.findByRole("alert")).textContent).toContain(
      "Reload to try again",
    );
    expect(view.queryByRole("status")).toBeNull();
  } finally {
    history.replaceState(null, "", url);
  }
});
