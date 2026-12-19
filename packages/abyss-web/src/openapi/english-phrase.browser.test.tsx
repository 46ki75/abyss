import { render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import spec from "../../../../crates/abyss-http-api-rust/tests/fixtures/equation.json";
import { EnglishPhrase } from "../components/english-phrase/EnglishPhrase";

function renderPhrase() {
  return render(() => <EnglishPhrase text="Unknown x² here." spec={spec} />);
}

test("rich links render without the URL.parse browser API", () => {
  const parse = Object.getOwnPropertyDescriptor(URL, "parse");
  try {
    Reflect.deleteProperty(URL, "parse");
    expect(renderPhrase().getByRole("link").getAttribute("href")).toBe(
      "/notes",
    );
  } finally {
    if (parse) Object.defineProperty(URL, "parse", parse);
  }
});

test("Notion text and highlight tokens render distinct from plain text", () => {
  const { getByText } = renderPhrase();
  const plain = getComputedStyle(getByText("."));
  expect(getComputedStyle(getByText("known")).color).not.toBe(plain.color);
  expect(getComputedStyle(getByText("Un")).backgroundColor).not.toBe(
    plain.backgroundColor,
  );
});

function renderLink(text: string) {
  return render(() => (
    <EnglishPhrase
      text={`Please${text}home.`}
      spec={{
        root: "phrase",
        elements: {
          phrase: {
            type: "Paragraph",
            props: {},
            children: ["before", "link", "after"],
          },
          before: { type: "RichText", props: { text: "Please" } },
          link: { type: "LinkText", props: { text, href: "/notes" } },
          after: { type: "RichText", props: { text: "home." } },
        },
      }}
    />
  ));
}

test("text following a multiline link continues on the last line", () => {
  const view = renderLink(" come\nback ");
  const first = view.getByText("Please").getBoundingClientRect();
  const last = view.getByText("home.").getBoundingClientRect();
  expect(last.top).toBeGreaterThan(first.top);
});

test("link runs preserve the word separators in selected text", () => {
  const view = renderLink(" come ");
  const reference = view.getByRole("region", { name: "Reference text" });
  const range = document.createRange();
  range.selectNodeContents(reference);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  try {
    expect(selection.toString()).toBe("Please come home.");
  } finally {
    selection.removeAllRanges();
  }
});

test.each(["reference", "link"])(
  "wide equations scroll from the focused %s across phrases",
  async (focus) => {
    await page.viewport(320, 568);
    const wide = structuredClone(spec);
    wide.elements["math::Text/2"].props.expression =
      "(a+b)^4=a^4+4a^3 b+6a^2 b^2+4ab^3+b^4";
    const [id, setId] = createSignal("a");
    const view = render(() => (
      <EnglishPhrase
        phraseId={id()}
        text="Expansion"
        spec={wide}
        onNext={() => setId("b")}
      />
    ));
    const reference = view.getByRole("region", { name: "Reference text" });
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth,
    );
    if (focus === "link") view.getByRole("link").focus();
    else reference.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(id()).toBe("a");
    await expect.poll(() => reference.scrollLeft).toBeGreaterThan(0);
    reference.scrollLeft = reference.scrollWidth;
    if (focus === "link") {
      // Chromium at 1.5×: both widths are integers, but scrollLeft is not.
      using _scale = vi
        .spyOn(window, "devicePixelRatio", "get")
        .mockReturnValue(1.5);
      Object.defineProperties(reference, {
        scrollWidth: { value: 360 },
        clientWidth: { value: 278 },
        scrollLeft: { value: 80.666664 },
      });
      await userEvent.keyboard("{ArrowRight}");
    } else {
      await userEvent.keyboard("d");
    }
    expect(id()).toBe("b");
    const next = view.getByRole("region", { name: "Reference text" });
    expect(next.scrollLeft).toBe(0);
    expect(document.activeElement).toBe(next);
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => next.scrollLeft).toBeGreaterThan(0);
    await userEvent.tab();
    expect(next.hasAttribute("tabindex")).toBe(false);
  },
);

test("display math does not introduce gaps inside formatted words", () => {
  const { getByText } = renderPhrase();
  const prefix = getByText("Un").getBoundingClientRect();
  const suffix = getByText("known").getBoundingClientRect();
  expect(suffix.left - prefix.right).toBeCloseTo(0, 0);
});

test("text, display math and the following link survive HTML parsing in order", () => {
  const reference = renderPhrase().getByRole("region", {
    name: "Reference text",
  });
  // Block math inside a paragraph would implicitly close it during SSR parsing.
  const parsed = document.createElement("template");
  parsed.innerHTML = reference.innerHTML;
  const phrase = parsed.content.firstElementChild!.firstElementChild!;
  expect(phrase.children).toHaveLength(3);
  expect(phrase.children[0].textContent).toBe("Unknown ");
  expect(phrase.children[1].querySelector("math")).not.toBeNull();
  expect(phrase.children[2].querySelector("a")?.getAttribute("href")).toBe(
    "/notes",
  );
});
