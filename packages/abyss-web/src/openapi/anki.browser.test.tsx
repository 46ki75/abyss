import { Renderer } from "@elmethis/solid-json-render";
import { elmethisBlockRegistry } from "@elmethis/solid-json-render/blocks";
import { render } from "@solidjs/testing-library";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import card from "../../../../crates/abyss-http-api-rust/tests/fixtures/anki.json";
import { isCenterVisible } from "../focus";
import type { components } from "./schema";

function renderSection(spec: components["schemas"]["AnkiSpec"]) {
  return render(() => (
    <Renderer registry={elmethisBlockRegistry} spec={spec} />
  ));
}

test("front keeps formatted text, display math and the link in reading order", () => {
  const { container } = renderSection(card.front);
  const parsed = document.createElement("template");
  parsed.innerHTML = container.innerHTML;
  const [start, equation, end] =
    parsed.content.firstElementChild!.firstElementChild!.children;
  expect(start.textContent).toBe("Find x");
  expect(equation.querySelector("math")).not.toBeNull();
  expect(end.querySelector("a")?.getAttribute("href")).toBe("/notes");
});

test("a toggle heading keeps its hint hidden until opened", async () => {
  const view = renderSection(card.front);
  const heading = view.getByRole("heading", { level: 3, name: "Hint" });
  const clue = view.getByText("Take the square root.");
  heading.scrollIntoView({ block: "center" });
  expect(isCenterVisible(clue)).toBe(false);
  await userEvent.click(heading);
  await expect.poll(() => isCenterVisible(clue)).toBe(true);
});

test("back renders the toggle summary and its ordered list", async () => {
  const view = renderSection(card.back);
  expect(view.getByRole("heading", { level: 2 }).textContent).toBe("Solutions");
  await userEvent.click(view.getByText("Show roots"));
  const list = view.getByRole("list");
  expect(list.tagName).toBe("OL");
  expect(Array.from(list.children, (item) => item.textContent)).toEqual([
    "x = 2",
    "x = -2",
  ]);
});

test("tab content is revealed only when its label is selected", async () => {
  const view = renderSection(card.explanation);
  const question = view.getByText("Check the sign.");
  const answer = view.getByText("Both are positive.");
  question.scrollIntoView({ block: "center" });
  // ElmTabs keeps the collapsed panel in the DOM.
  const visible = () => [isCenterVisible(question), isCenterVisible(answer)];
  await expect.poll(visible).toEqual([true, false]);
  await userEvent.click(view.getByText("Answer"));
  await expect.poll(visible).toEqual([false, true]);
});

test("explanation renders the quote, code and both table header axes", () => {
  const view = renderSection(card.explanation);
  expect(view.container.querySelector("blockquote")?.textContent).toBe(
    "Square each value.",
  );
  expect(view.container.querySelector("pre")?.textContent).toBe("2 * 2 = 4");
  expect(
    view.getAllByRole("columnheader").map((cell) => cell.textContent),
  ).toEqual(["Root", "Square"]);
  expect(view.getByRole("rowheader").textContent).toBe("2");
  expect(view.getByRole("cell").textContent).toBe("4");
});
