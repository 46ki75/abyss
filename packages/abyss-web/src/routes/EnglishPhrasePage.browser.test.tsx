import { render } from "@solidjs/testing-library";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { phrase } from "../../tests/english-phrase";
import { api } from "../openapi/client";
import { EnglishPhrasePage } from "./EnglishPhrasePage";

test("advancing from the bottom of a long phrase reveals the start of the next one", async () => {
  await page.viewport(360, 600);
  const stub = {
    onRequest: () =>
      Response.json([
        phrase("a", "First phrase. ".repeat(150)),
        phrase("b", "Next phrase. ".repeat(200)),
      ]),
  };
  api.use(stub);
  try {
    const view = render(() => <EnglishPhrasePage />);
    const next = await view.findByRole("button", { name: "Next phrase" });
    const reference = view.getByRole("region", { name: "Reference text" });
    window.scrollTo(0, document.documentElement.scrollHeight);
    expect(reference.getBoundingClientRect().top).toBeLessThan(0);
    await userEvent.click(next);
    await view.findByText("Phrase 2 of 2");
    const top = reference.getBoundingClientRect().top;
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThan(window.innerHeight);
  } finally {
    api.eject(stub);
  }
});
