import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { phrase } from "../../tests/english-phrase";
import { api } from "../openapi/client";
import { EnglishPhrasePage } from "./EnglishPhrasePage";

test("short viewports keep the next phrase and focused link above the recorder", async () => {
  await page.viewport(568, 320);
  using microphone = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
  const stub = {
    onRequest: () =>
      Response.json([phrase("a", "First."), phrase("b", "Second.")]),
  };
  api.use(stub);
  try {
    const view = render(() => (
      <div style={{ "padding-top": "10rem" }}>
        <EnglishPhrasePage />
      </div>
    ));
    const link = await view.findByRole("link", { name: "Open in Notion" });
    const recorder = view.getByRole("region", { name: "Voice recorder" });
    const top = () => recorder.parentElement!.getBoundingClientRect().top;
    expect(
      view.getByText("First.").getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(top());
    window.scrollTo(0, 0);
    await userEvent.keyboard("d");
    const second = await view.findByText("Second.");
    expect(second.getBoundingClientRect().bottom).toBeLessThanOrEqual(top());

    const before = top();
    await userEvent.click(
      view.getByRole("button", { name: "Start recording" }),
    );
    await view.findByRole("alert");
    expect(microphone).toHaveBeenCalledOnce();
    await expect.poll(top).toBeLessThan(before);
    await expect
      .poll(() => second.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(top());
    window.scrollTo(0, 0);
    view
      .getByRole("button", { name: "Refresh English phrases" })
      .focus({ preventScroll: true });
    await userEvent.tab();
    expect(document.activeElement).toBe(link);
    expect(link.getBoundingClientRect().bottom).toBeLessThanOrEqual(top());
  } finally {
    api.eject(stub);
  }
});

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
