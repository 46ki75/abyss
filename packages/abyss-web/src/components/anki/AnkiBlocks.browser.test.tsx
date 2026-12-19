import type { Spec } from "@elmethis/solid-json-render";
import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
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

test("emoji callout icons have distinct accessible names", () => {
  const icon = (emoji: string) => ({
    type: "NotionCallout",
    props: { icon: { kind: "emoji", emoji } },
    children: ["content"],
  });
  const view = renderBlocks({
    root: "root",
    elements: {
      root: { type: "Column", props: {}, children: ["yes", "no"] },
      yes: icon("✅"),
      no: icon("❌"),
      content: { type: "RichText", props: { text: "Example" } },
    },
  });
  for (const name of ["✅", "❌"]) {
    expect(view.getByRole("img", { name }).textContent).toBe(name);
  }
});

test("callout images preserve supplied names and hide decorative icons from assistive technology", () => {
  const callout = (alt?: string) => ({
    type: "NotionCallout",
    props: { icon: { kind: "image", src: "/tests/anki.svg", alt } },
    children: ["content"],
  });
  const view = renderBlocks({
    root: "root",
    elements: {
      root: { type: "Column", props: {}, children: ["decorative", "named"] },
      decorative: callout(),
      named: callout("Correct"),
      content: { type: "RichText", props: { text: "Example" } },
    },
  });
  const icons = view.container.querySelectorAll("img");
  expect(icons).toHaveLength(2);
  expect(icons[0].getAttribute("alt")).toBe("");
  expect(view.getAllByRole("img")).toHaveLength(1);
  expect(view.getByRole("img", { name: "Correct" }) === icons[1]).toBe(true);
});

test("external file activation uses a native link, not a CORS fetch", async () => {
  using fetch = vi
    .spyOn(window, "fetch")
    .mockRejectedValue(new TypeError("CORS"));
  const src = "https://files.example.test/attachment?id=1%2B2";
  const view = renderBlocks({
    root: "file",
    elements: {
      file: {
        type: "File",
        props: { src, name: "Review notes.pdf", filesize: "1.5 MB" },
      },
    },
  });
  const link = view.getByRole<HTMLAnchorElement>("link", {
    name: /Review notes\.pdf/,
  });
  const click = vi.fn((event: Event) => event.preventDefault());
  link.addEventListener("click", click);
  expect(link.href).toBe(src);
  expect(link.hasAttribute("download")).toBe(false);
  expect(link.target).toBe("_blank");
  expect(link.relList.contains("noopener")).toBe(true);
  expect(link.relList.contains("noreferrer")).toBe(true);
  expect(link.title).toBe("Review notes.pdf");
  expect(link.textContent).toContain("1.5 MB");
  view.getByRole("button", { name: "Next" }).focus();
  await userEvent.tab({ shift: true });
  expect(document.activeElement).toBe(link);
  await userEvent.keyboard("{Enter}");
  expect(click).toHaveBeenCalledOnce();
  await userEvent.click(link);
  expect(click).toHaveBeenCalledTimes(2);
  expect(fetch).not.toHaveBeenCalled();
});

test("media links and image previews work without URL.parse", () => {
  const parse = Object.getOwnPropertyDescriptor(URL, "parse");
  try {
    Reflect.deleteProperty(URL, "parse");
    const view = renderBlocks({
      root: "root",
      elements: {
        root: { type: "Column", props: {}, children: ["file", "image"] },
        file: { type: "File", props: { src: "/test.pdf" } },
        image: { type: "BlockImage", props: { src: "/tests/anki.svg" } },
      },
    });
    expect(view.getByRole("link", { name: "test.pdf" })).toBeTruthy();
    expect(view.getByRole("button", { name: /Zoom/ })).toBeTruthy();
  } finally {
    if (parse) Object.defineProperty(URL, "parse", parse);
  }
});

test("a local file falls back to the filename without the query or fragment", () => {
  const view = renderBlocks({
    root: "file",
    elements: {
      file: { type: "File", props: { src: "/files/notes.pdf?id=1#page=2" } },
    },
  });
  const link = view.getByRole<HTMLAnchorElement>("link", { name: "notes.pdf" });
  expect(link.download).toBe("notes.pdf");
});

test.each([
  "",
  "javascript:bad",
  "data:text/plain,bad",
  `//user@${location.host}/tests/anki.svg`,
])("unsafe media URL %j creates neither a link nor an image", (src) => {
  const view = renderBlocks({
    root: "root",
    elements: {
      root: { type: "Column", props: {}, children: ["file", "image"] },
      file: { type: "File", props: { src } },
      image: { type: "BlockImage", props: { src } },
    },
  });
  expect(view.container.querySelector("a, img, dialog")).toBeNull();
});

async function renderDiagram() {
  const view = renderBlocks({
    root: "image",
    elements: {
      image: {
        type: "BlockImage",
        props: {
          src: "/tests/anki.svg",
          alt: "Diagram",
          caption: "Figure 1",
          width: 48,
          height: 32,
        },
      },
    },
  });
  const image = view.getByRole<HTMLImageElement>("img", { name: "Diagram" });
  await image.decode();
  return { view, image };
}

test("a caption names the image and zoom button when the card omits alt text", () => {
  const view = renderBlocks({
    root: "image",
    elements: {
      image: {
        type: "BlockImage",
        props: {
          src: new URL("/tests/anki.svg", location.href).href,
          caption: "Map",
        },
      },
    },
  });
  expect(view.getByRole("img", { name: "Map" })).toBeTruthy();
  expect(view.getByRole("button", { name: /Zoom.*Map/ })).toBeTruthy();
});

test("the zoom button opens a named modal with a keyboard-operable close button", async () => {
  const { view, image } = await renderDiagram();
  expect(image.width).toBe(48);
  expect(image.height).toBe(32);
  expect(image.hasAttribute("tabindex")).toBe(false);
  const caption = view.getByText("Figure 1");
  expect(caption.closest("button")).toBeNull();
  expect(caption.closest("figcaption")?.parentElement).toBe(
    image.closest("figure"),
  );
  const zoom = view.getByRole("button", { name: /Zoom.*Diagram/ });
  view.getByRole("button", { name: "Next" }).focus();
  await userEvent.tab({ shift: true });
  expect(document.activeElement).toBe(zoom);
  await userEvent.keyboard("{Enter}");
  const dialog = view.getByRole("dialog", { name: /Diagram/ });
  expect(dialog.matches(":modal")).toBe(true);
  expect(dialog.closest("button")).toBeNull();
  expect(dialog.contains(document.activeElement)).toBe(true);
  const close = view.getByRole("button", { name: "Close" });
  await userEvent.tab();
  expect(document.activeElement).toBe(close);
  await userEvent.keyboard(" ");
  expect(view.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(zoom);
});

test("Escape dismisses an image opened with the mouse and restores focus", async () => {
  const { view, image } = await renderDiagram();
  await userEvent.click(image);
  const dialog = view.getByRole<HTMLDialogElement>("dialog");
  await userEvent.keyboard("{Escape}");
  expect(dialog.open).toBe(false);
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: /Zoom.*Diagram/ }),
  );
});

test("clicking the zoomed image or backdrop closes the dialog", async () => {
  const { view, image } = await renderDiagram();
  await userEvent.click(image);
  const dialog = view.getByRole<HTMLDialogElement>("dialog");
  const enlarged = dialog.querySelector("img")!;
  await enlarged.decode();
  expect(enlarged.width).toBeGreaterThan(image.width);
  expect(enlarged.alt).toBe(image.alt);
  expect(enlarged.src).toBe(image.src);
  await userEvent.keyboard("{Enter}s");
  expect(dialog.open).toBe(true);
  await userEvent.click(enlarged);
  expect(dialog.open).toBe(false);
  const zoom = view.getByRole("button", { name: /Zoom.*Diagram/ });
  expect(document.activeElement).toBe(zoom);
  await userEvent.keyboard(" ");
  expect(dialog.open).toBe(true);
  expect(dialog.getBoundingClientRect().left).toBeGreaterThan(2);
  await userEvent.click(dialog, { position: { x: -2, y: 1 } });
  expect(dialog.open).toBe(false);
  expect(document.activeElement).toBe(zoom);
});

test.each([
  ["notes", hint, "Clue"],
  ["Problem", tabs, "Proof"],
] as const)(
  "hidden content after %s starts unmounted and out of the tab order",
  async (name, spec, hidden) => {
    const view = renderBlocks(spec);
    expect(view.queryByText(hidden)).toBeNull();
    view.getByRole("link", { name }).focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(
      view.getByRole("button", { name: "Next" }),
    );
  },
);

test.each(["disclosure", "tab panel"])(
  "hiding a %s pauses nested audio and video without resetting the disclosure",
  async (container) => {
    const view = renderBlocks({
      ...tabs,
      elements: {
        ...tabs.elements,
        ...hint.elements,
        second: { ...tabs.elements.second, children: ["hint"] },
        hint: { ...hint.elements.hint, children: ["audio", "video", "icon"] },
        audio: { type: "Audio", props: { src: "/clip.wav" } },
        video: { type: "Video", props: { src: "/clip.webm" } },
        icon: { type: "Icon", props: { src: "/tests/anki.svg", alt: "Cue" } },
      },
    });
    const answer = view.getByRole("tab", { name: "Answer source" });
    const panel = document.getElementById(
      answer.getAttribute("aria-controls")!,
    )!;
    expect(panel.childElementCount).toBe(0);
    answer.focus();
    await userEvent.keyboard("{Enter}");
    const toggle = view.getByRole("button", { name: /^Hint/ });
    expect(panel.querySelector("audio, video, img")).toBeNull();
    await userEvent.click(toggle);
    const icon = view.getByRole("img", { name: "Cue" });
    const audio = panel.querySelector("audio")!;
    const video = panel.querySelector("video")!;
    const context = new AudioContext();
    try {
      const { stream } = context.createMediaStreamDestination();
      audio.srcObject = video.srcObject = stream;
      await Promise.all([audio.play(), video.play()]);
      expect([audio.paused, video.paused]).toEqual([false, false]);

      if (container === "disclosure") {
        await userEvent.click(toggle);
      } else {
        answer.focus();
        await userEvent.keyboard("{ArrowLeft}");
      }
      expect([audio.paused, video.paused]).toEqual([true, true]);
      expect(panel.querySelector("audio")).toBe(audio);
      expect(panel.querySelector("video")).toBe(video);

      if (container === "tab panel") await userEvent.keyboard("{ArrowRight}");
      expect(
        view.getByRole("button", {
          name: /^Hint/,
          expanded: container === "tab panel",
        }),
      ).toBe(toggle);
      if (container === "disclosure") await userEvent.click(toggle);
      expect(view.getByRole("img", { name: "Cue" })).toBe(icon);
    } finally {
      await context.close();
    }
  },
);

test.each([
  { children: [], name: "Details" },
  { children: ["icon"], name: "Diagram" },
])(
  "a heading without text names its disclosure $name",
  ({ children, name }) => {
    const view = renderBlocks({
      ...hint,
      elements: {
        ...hint.elements,
        heading: { ...hint.elements.heading, children },
        icon: {
          type: "Icon",
          props: { src: "/tests/anki.svg", alt: "Diagram" },
        },
      },
    });
    expect(view.getByRole("button", { name })).toBeTruthy();
  },
);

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

test("whitespace-only rich text gives the tab and panel their fallback name", () => {
  const view = renderBlocks({
    ...tabs,
    elements: {
      ...tabs.elements,
      prompt: { type: "RichText", props: { text: " \t\n " } },
    },
  });
  expect(view.getByRole("tab", { name: "Tab 1" })).toBeTruthy();
  expect(view.getByRole("tabpanel", { name: "Tab 1" })).toBeTruthy();
});

test("a space between differently formatted tab label runs has visible width", () => {
  const view = renderBlocks({
    ...tabs,
    elements: {
      ...tabs.elements,
      question: { ...tabs.elements.question, children: ["now", "here"] },
      now: { type: "RichText", props: { text: "Now " } },
      here: { type: "RichText", props: { text: "here", decoration: ["bold"] } },
    },
  });
  const run = view.getByText("Now").firstChild!;
  const space = document.createRange();
  space.setStart(run, 3);
  space.setEnd(run, 4);
  const { width, right } = space.getBoundingClientRect();
  expect(width).toBeGreaterThan(1);
  expect(view.getByText("here").getBoundingClientRect().left).toBeCloseTo(
    right,
    0,
  );
});

test("a wide tab equation can be panned by keyboard without overlapping the next label", async () => {
  await page.viewport(320, 568);
  const view = renderBlocks({
    ...tabs,
    elements: {
      ...tabs.elements,
      prompt: {
        type: "Katex",
        props: {
          expression:
            "(a+b)^5 = a^5 + 5a^4b + 10a^3b^2 + 10a^2b^3 + 5ab^4 + b^5",
        },
      },
    },
  });
  view.container.style.paddingInline = "1.5rem";
  const [first, second] = view.getAllByRole("tab");
  const bar = await view.findByRole("group", { name: "Tab labels" });
  const math = view.container.querySelector("math")!;
  const start = math.getBoundingClientRect();
  expect(start.width).toBeGreaterThan(bar.clientWidth);
  expect(start.left).toBeGreaterThanOrEqual(bar.getBoundingClientRect().left);
  expect(start.right).toBeLessThanOrEqual(second.getBoundingClientRect().left);
  first.focus();
  await userEvent.tab({ shift: true });
  expect(document.activeElement === bar).toBe(true);
  await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
  await expect
    .poll(() => math.getBoundingClientRect().right)
    .toBeLessThanOrEqual(bar.getBoundingClientRect().right);
  expect(first.getAttribute("aria-selected")).toBe("true");
  await userEvent.tab();
  await userEvent.keyboard("{ArrowRight}");
  expect(document.activeElement === second).toBe(true);
  await page.viewport(1024, 568);
  await expect.poll(() => bar.tabIndex).toBe(-1);
});

test("the last number of a long sum cannot spill onto the next tab", async () => {
  await page.viewport(320, 568);
  const expression = Array.from({ length: 25 }, (_, i) => i + 1).join("+");
  const view = renderBlocks({
    ...tabs,
    elements: {
      ...tabs.elements,
      prompt: { type: "Katex", props: { expression } },
    },
  });
  const [first, second] = view.getAllByRole("tab");
  first.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(document.activeElement === second).toBe(true);
  // MathML glyphs can extend past the math element's own layout box.
  const numbers = view.container.querySelectorAll("math mn");
  const number = numbers[numbers.length - 1];
  expect(number.textContent).toBe("25");
  expect(number.getBoundingClientRect().right).toBeLessThanOrEqual(
    second.getBoundingClientRect().left,
  );
});

test.each([320, 1024])(
  "keyboard navigation exposes the whole rich tab label at %i px",
  async (width) => {
    await page.viewport(width, 568);
    const view = renderBlocks({
      ...tabs,
      elements: {
        ...tabs.elements,
        question: {
          ...tabs.elements.question,
          children: ["prompt", "emphasis"],
        },
        prompt: {
          type: "RichText",
          props: { text: "Read the whole paragraph. ".repeat(5) },
        },
        emphasis: {
          type: "RichText",
          props: { text: "Including the end.", decoration: ["bold"] },
        },
        source: {
          ...tabs.elements.source,
          props: { href: "/source", text: "long".repeat(19) },
        },
      },
    });
    const bar = view.getByRole("tablist").parentElement!;
    const [first, second, last] = view.getAllByRole("tab");
    first.focus();
    for (const [key, tab] of [
      ["Home", first],
      ["ArrowRight", second],
      ["End", last],
      ["Home", first],
    ] as const) {
      await userEvent.keyboard(`{${key}}`);
      expect(document.activeElement === tab).toBe(true);
      const label = document.getElementById(
        tab.getAttribute("aria-labelledby")!,
      )!;
      const range = document.createRange();
      range.selectNodeContents(label);
      const box = bar.getBoundingClientRect();
      const content = range.getBoundingClientRect();
      expect(content.left, key).toBeGreaterThanOrEqual(box.left - 1);
      expect(content.right, key).toBeLessThanOrEqual(box.right + 1);
    }
  },
);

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
  expect(source.closest("button, [role=tab], [role=tablist]")).toBeNull();
  expect(source.getAttribute("href")).toBe(tabs.elements.source.props.href);
  const activate = vi.fn((event: Event) => event.preventDefault());
  source.addEventListener("click", activate);
  question.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(source);
  await userEvent.keyboard("{Enter}");
  await userEvent.click(source);
  expect(activate).toHaveBeenCalledTimes(2);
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
  expect(view.queryByText("Practice")).toBeNull();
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
  const source = view.getByRole("link", { name: "source" });
  await userEvent.click(details);
  expect(view.getAllByRole("tablist")).toHaveLength(1);
  expect(view.queryByRole("link", { name: "source" })).toBeNull();
  back.focus();
  await userEvent.keyboard("{Home}");
  expect(view.getByText("Practice")).toBeTruthy();
  expect(view.queryByRole("button", { name: "Details" })).toBeNull();
  await userEvent.keyboard("{End}");
  expect(details.getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(details);
  expect(view.getByRole("link", { name: "source" })).toBe(source);
  expect(view.getByRole("tab", { name: "Answer source", selected: true })).toBe(
    answer,
  );
});
