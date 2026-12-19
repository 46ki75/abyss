import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { expect, test } from "vitest";
import { EnglishPhraseContainer } from "./EnglishPhraseContainer";

test("keeps the recorder separate and preserves its settings when advancing", () => {
  const [text, setText] = createSignal("Good morning!");
  const view = render(() => (
    <EnglishPhraseContainer
      phrase={{ text: text(), onNext: () => setText("Good afternoon!") }}
    />
  ));
  const phrase = view.getByRole("region", { name: "English phrase" });
  const recorder = view.getByRole("region", { name: "Voice recorder" });
  expect(phrase.contains(recorder)).toBe(false);
  const autoplay = view.getByRole<HTMLInputElement>("checkbox", {
    name: "Autoplay recording",
  });
  flush(() => autoplay.click());
  flush(() => fireEvent.keyDown(document.body, { key: "ArrowRight" }));
  expect(phrase.textContent).toContain("Good afternoon!");
  expect(view.getByRole("region", { name: "Voice recorder" })).toBe(recorder);
  expect(autoplay.checked).toBe(false);
});
