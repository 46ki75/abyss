import { Renderer } from "@elmethis/solid-json-render";
import { elmethisBlockRegistry } from "@elmethis/solid-json-render/blocks";
import { render } from "@solidjs/testing-library";
import { expect, test } from "vitest";
import spec from "../../../../crates/abyss-http-api-rust/tests/fixtures/equation.json";

function renderPhrase() {
  return render(() => (
    <Renderer registry={elmethisBlockRegistry} spec={spec} />
  ));
}

test("Notion text and highlight tokens render distinct from plain text", () => {
  const { getByText } = renderPhrase();
  const plain = getComputedStyle(getByText("."));
  expect(getComputedStyle(getByText("known")).color).not.toBe(plain.color);
  expect(getComputedStyle(getByText("Un")).backgroundColor).not.toBe(
    plain.backgroundColor,
  );
});

test("display math does not introduce gaps inside formatted words", () => {
  const { getByText } = renderPhrase();
  const prefix = getByText("Un").getBoundingClientRect();
  const suffix = getByText("known").getBoundingClientRect();
  expect(suffix.left - prefix.right).toBeCloseTo(0, 0);
});

test("text, display math and the following link survive HTML parsing in order", () => {
  const { container } = renderPhrase();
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
