import type { Spec } from "@elmethis/solid-json-render";
import { render } from "@solidjs/testing-library";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { tap } from "../../../tests/pointer";
import { AnkiBlocks } from "./AnkiBlocks";

const hint = {
  root: "hint",
  elements: {
    hint: {
      type: "Toggle",
      props: {},
      slots: { summary: ["heading"] },
      children: ["clue"],
    },
    heading: {
      type: "Heading",
      props: { level: 3 },
      children: ["title", "notes"],
    },
    title: { type: "RichText", props: { text: "Hint ", decoration: ["bold"] } },
    notes: { type: "LinkText", props: { text: "notes", href: "/notes" } },
    clue: { type: "LinkText", props: { text: "Clue", href: "/clue" } },
  },
} satisfies Spec;

const tabs = {
  root: "tabs",
  elements: {
    tabs: {
      type: "ContentTabs",
      props: {},
      slots: { labels: ["question", "answer", "empty"] },
      children: ["first", "second", "third"],
    },
    question: {
      type: "ContentTabLabel",
      props: { value: "0" },
      children: ["prompt"],
    },
    prompt: {
      type: "RichText",
      props: { text: "Question", decoration: ["italic"] },
    },
    answer: {
      type: "ContentTabLabel",
      props: { value: "1" },
      children: ["solution", "source"],
    },
    solution: { type: "RichText", props: { text: "Answer " } },
    source: { type: "LinkText", props: { text: "source", href: "/source" } },
    empty: { type: "ContentTabLabel", props: { value: "2" }, children: [] },
    first: { type: "ContentTab", props: { value: "0" }, children: ["problem"] },
    second: { type: "ContentTab", props: { value: "1" }, children: ["proof"] },
    third: { type: "ContentTab", props: { value: "2", text: "Extra" } },
    problem: { type: "LinkText", props: { text: "Problem", href: "/problem" } },
    proof: { type: "LinkText", props: { text: "Proof", href: "/proof" } },
  },
} satisfies Spec;

function renderBlocks(spec: Spec) {
  return render(() => (
    <>
      <AnkiBlocks spec={spec} />
      <button type="button">Next</button>
    </>
  ));
}

test.each([
  ["notes", hint],
  ["Problem", tabs],
] as const)("Tab skips collapsed content after %s", async (name, spec) => {
  const view = renderBlocks(spec);
  view.getByRole("link", { name }).focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Next" }),
  );
});

test("a linked heading names the disclosure without nesting or disabling its link", async () => {
  const view = renderBlocks(hint);
  const heading = view.getByRole("heading", { level: 3 });
  expect(heading.querySelector("strong")?.textContent).toBe("Hint ");
  const toggle = view.getByRole("button", {
    name: /^Hint\s*notes$/,
    expanded: false,
  });
  expect(toggle).toBeInstanceOf(HTMLButtonElement);
  expect(toggle.contains(heading)).toBe(false);
  const notes = view.getByRole("link", { name: "notes" });
  expect(notes.closest("button")).toBeNull();
  notes.addEventListener("click", (event) => event.preventDefault());
  await userEvent.click(notes);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(view.queryByRole("link", { name: "Clue" })).toBeNull();
  await userEvent.tab({ shift: true });
  expect(document.activeElement).toBe(toggle);
  await userEvent.keyboard("{Enter}");
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const clue = view.getByRole("link", { name: "Clue" });
  expect(
    document
      .getElementById(toggle.getAttribute("aria-controls")!)
      ?.contains(clue),
  ).toBe(true);
  await userEvent.tab();
  expect(document.activeElement).toBe(notes);
  await userEvent.tab();
  expect(document.activeElement).toBe(clue);
  toggle.focus();
  await userEvent.keyboard(" ");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(view.queryByRole("link", { name: "Clue" })).toBeNull();
  await tap(view.getByText("Hint"));
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
});

test("rich tab labels select one named panel with roving focus and keep their links independent", async () => {
  const view = renderBlocks(tabs);
  const question = view.getByRole("tab", { name: "Question", selected: true });
  const answer = view.getByRole("tab", {
    name: "Answer source",
    selected: false,
  });
  const third = view.getByRole("tab", { name: "Tab 3" });
  expect(
    view.getByRole("tablist", { name: "Card content" }).contains(question),
  ).toBe(true);
  expect(view.getByText("Question").closest("em")).not.toBeNull();
  const source = view.getByRole("link", { name: "source" });
  expect(source.closest("button, [role=tab]")).toBeNull();
  source.addEventListener("click", (event) => event.preventDefault());
  await userEvent.click(source);
  expect(view.getByRole("link", { name: "Problem" })).toBeTruthy();
  expect(view.queryByRole("link", { name: "Proof" })).toBeNull();

  function selected(tab: HTMLElement, name: string) {
    expect(document.activeElement).toBe(tab);
    for (const option of [question, answer, third]) {
      expect(option.tabIndex).toBe(option === tab ? 0 : -1);
      expect(option.getAttribute("aria-selected")).toBe(String(option === tab));
    }
    const panel = view.getByRole("tabpanel", { name });
    expect(panel.id).toBe(tab.getAttribute("aria-controls"));
    expect(panel.getAttribute("aria-labelledby")?.split(" ")).toContain(tab.id);
    expect(view.getAllByRole("tabpanel")).toHaveLength(1);
  }

  await userEvent.tab({ shift: true });
  selected(question, "Question");
  await userEvent.keyboard("{ArrowLeft}");
  selected(third, "Tab 3");
  await userEvent.keyboard("{ArrowRight}");
  selected(question, "Question");
  await userEvent.keyboard("{End}");
  selected(third, "Tab 3");
  await userEvent.keyboard("{Home}");
  selected(question, "Question");
  await tap(view.getByText("Answer"));
  selected(answer, "Answer source");
  question.focus();
  await userEvent.keyboard(" ");
  selected(question, "Question");
  answer.focus();
  await userEvent.keyboard("{Enter}");
  selected(answer, "Answer source");
  expect(view.queryByRole("link", { name: "Problem" })).toBeNull();
  await userEvent.tab();
  expect(document.activeElement).toBe(source);
  await userEvent.tab();
  expect(document.activeElement).toBe(view.getByRole("tabpanel"));
  await userEvent.tab();
  expect(document.activeElement).toBe(
    view.getByRole("link", { name: "Proof" }),
  );
});

test("nested tab sets keep independent selection, panel IDs and disclosure state", async () => {
  const view = renderBlocks({
    root: "outer",
    elements: {
      ...tabs.elements,
      outer: {
        type: "ContentTabs",
        props: { defaultValue: "1" },
        slots: { labels: ["front", "back"] },
        children: ["frontPanel", "backPanel"],
      },
      front: { type: "ContentTabLabel", props: { value: "0", text: "Front" } },
      back: { type: "ContentTabLabel", props: { value: "1", text: "Back" } },
      frontPanel: {
        type: "ContentTab",
        props: { value: "0", text: "Practice" },
      },
      backPanel: {
        type: "ContentTab",
        props: { value: "1" },
        children: ["details"],
      },
      details: {
        type: "Toggle",
        props: { open: true, summary: "Details" },
        children: ["tabs"],
      },
    },
  });
  const back = view.getByRole("tab", { name: "Back", selected: true });
  const details = view.getByRole("button", { name: "Details", expanded: true });
  view.getByRole("tab", { name: "Question" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  const answer = view.getByRole("tab", {
    name: "Answer source",
    selected: true,
  });
  expect(answer.id).not.toBe(back.id);
  expect(answer.getAttribute("aria-controls")).not.toBe(
    back.getAttribute("aria-controls"),
  );
  expect(back.getAttribute("aria-selected")).toBe("true");
  await userEvent.click(details);
  expect(view.getAllByRole("tablist")).toHaveLength(1);
  back.focus();
  await userEvent.keyboard("{Home}");
  expect(view.queryByRole("button", { name: "Details" })).toBeNull();
  await userEvent.keyboard("{End}");
  expect(details.getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(details);
  expect(view.getByRole("tab", { name: "Answer source", selected: true })).toBe(
    answer,
  );
});
