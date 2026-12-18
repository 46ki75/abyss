import { Renderer } from "@elmethis/solid-json-render";
import { elmethisBlockRegistry } from "@elmethis/solid-json-render/blocks";
import { render } from "@solidjs/testing-library";
import { expect, test } from "vitest";
import spec from "../../../../crates/abyss-http-api-rust/tests/fixtures/equation.json";

test("display math does not introduce gaps inside formatted words", () => {
  const { getByText } = render(() => (
    <Renderer registry={elmethisBlockRegistry} spec={spec} />
  ));
  const prefix = getByText("Un").getBoundingClientRect();
  const suffix = getByText("known").getBoundingClientRect();
  expect(suffix.left - prefix.right).toBeCloseTo(0, 0);
});

test("text, display math and the following link survive HTML parsing in order", () => {
  const { container } = render(() => (
    <Renderer registry={elmethisBlockRegistry} spec={spec} />
  ));
  // Block math inside a paragraph would implicitly close it during SSR parsing.
  const parsed = document.createElement("template");
  parsed.innerHTML = container.innerHTML;
  const phrase = parsed.content.firstElementChild!.firstElementChild!;
  expect(phrase.children).toHaveLength(3);
  expect(phrase.children[0].textContent).toBe("Unknown ");
  expect(phrase.children[1].querySelector("math")).not.toBeNull();
  expect(phrase.children[2].querySelector("a")?.getAttribute("href")).toBe(
    "/notes",
  );
});
