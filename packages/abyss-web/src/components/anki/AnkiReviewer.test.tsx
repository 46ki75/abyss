import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { expect, test, vi } from "vitest";
import { blocks } from "../../../tests/anki";
import { AnkiReviewer } from "./AnkiReviewer";

test.each(["Enter", " "])(
  "%j reveals both sections before grades are available",
  (key) => {
    const rate = vi.fn();
    const view = render(() => <AnkiReviewer blocks={blocks()} onRate={rate} />);
    expect(view.getByText("Question").closest("strong")).not.toBeNull();
    expect(view.container.textContent).not.toMatch(/Answer text|Reason/);
    flush(() => fireEvent.keyDown(document.body, { key: "s" }));
    expect(rate).not.toHaveBeenCalled();
    flush(() => fireEvent.keyDown(document.body, { key }));
    expect(view.getByText("Answer text")).toBeTruthy();
    expect(view.getByText("Reason")).toBeTruthy();
    expect(view.getAllByRole("button")).toHaveLength(6);
    expect(view.queryByRole("button", { name: "Show answer" })).toBeNull();
  },
);

test("maps the same six buttons and shortcuts to server ratings, respecting disabled state and cleanup", () => {
  const rate = vi.fn();
  const [disabled, setDisabled] = createSignal(false);
  const view = render(() => (
    <AnkiReviewer blocks={blocks()} onRate={rate} disabled={disabled()} />
  ));
  flush(() => view.getByRole("button", { name: "Show answer" }).click());
  for (const [rating, key] of [..."qweasd"].entries()) {
    const button = view.getAllByRole("button")[rating];
    expect(button.getAttribute("aria-keyshortcuts")).toBe(key);
    fireEvent.keyDown(document.body, { key });
    button.click();
    expect(rate.mock.calls).toEqual([[rating], [rating]]);
    rate.mockClear();
  }
  flush(() => setDisabled(true));
  fireEvent.keyDown(document.body, { key: "s" });
  view.getByRole("button", { name: "Correct" }).click();
  flush(() => setDisabled(false));
  view.unmount();
  fireEvent.keyDown(document.body, { key: "s" });
  expect(rate).not.toHaveBeenCalled();
});

test("leaves interactive controls, key repeat, composition, and modified shortcuts alone", () => {
  const rate = vi.fn();
  const view = render(() => <AnkiReviewer blocks={blocks()} onRate={rate} />);
  const controls = [
    "input",
    "button",
    "a",
    "textarea",
    "select",
    "video",
    "audio",
  ].map((tag) => view.container.appendChild(document.createElement(tag)));
  for (const element of controls) fireEvent.keyDown(element, { key: "Enter" });
  expect(view.queryByText("Answer text")).toBeNull();
  flush(() => fireEvent.keyDown(document.body, { key: "Enter" }));
  for (const element of controls) fireEvent.keyDown(element, { key: "s" });
  for (const flag of [
    "repeat",
    "altKey",
    "ctrlKey",
    "metaKey",
    "shiftKey",
    "isComposing",
  ]) {
    fireEvent.keyDown(document.body, { key: "s", [flag]: true });
  }
  expect(rate).not.toHaveBeenCalled();
});
