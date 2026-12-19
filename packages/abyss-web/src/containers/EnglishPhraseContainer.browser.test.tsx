import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { EnglishPhraseContainer } from "./EnglishPhraseContainer";

test.each([320, 1024])(
  "the recorder stays at the viewport bottom without covering the last control at %i px",
  async (width) => {
    await page.viewport(width, 600);
    using microphone = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    const view = render(() => (
      <div class="home home-content">
        <EnglishPhraseContainer
          phrase={{ text: "A long phrase. ".repeat(300), onNext: vi.fn() }}
        />
      </div>
    ));
    const recorder = view.getByRole("region", { name: "Voice recorder" });
    const next = view.getByRole("button", { name: "Next phrase" });
    const initial = recorder.getBoundingClientRect();
    expect(initial.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(initial.bottom).toBeGreaterThanOrEqual(window.innerHeight - 16);
    expect(initial.left).toBeGreaterThanOrEqual(0);
    expect(initial.right).toBeLessThanOrEqual(window.innerWidth);

    await userEvent.click(
      view.getByRole("button", { name: "Start recording" }),
    );
    await view.findByRole("alert");
    expect(microphone).toHaveBeenCalledOnce();
    await expect
      .poll(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        return next.getBoundingClientRect().bottom;
      })
      .toBeLessThan(recorder.getBoundingClientRect().top);
    expect(window.scrollY).toBeGreaterThan(0);
    expect(recorder.getBoundingClientRect().bottom).toBe(initial.bottom);
  },
);
