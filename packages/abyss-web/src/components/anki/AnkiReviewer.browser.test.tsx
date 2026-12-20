import { Renderer } from "@elmethis/solid-json-render";
import { elmethisBlockRegistry } from "@elmethis/solid-json-render/blocks";
import { render, within } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { blocks, notionColors, paletteCard } from "../../../tests/anki";
import { contrast, pixelContrast } from "../../../tests/contrast";
import { tap, tapAt } from "../../../tests/pointer";
import { isCenterVisible } from "../../focus";
import { AnkiReviewer } from "./AnkiReviewer";

function renderCard(sample: ReturnType<typeof blocks>, scheme = "light") {
  return render(() => (
    <div class="home home-content" style={{ "color-scheme": scheme }}>
      <AnkiReviewer blocks={sample} onRate={vi.fn()} />
    </div>
  ));
}

// Render the same spec outside the page and reviewer styles. This follows
// Elmethis theme updates without duplicating its palette in test fixtures.
function elmethis(sample: ReturnType<typeof blocks>, scheme: string) {
  const { container } = render(() => (
    <Renderer registry={elmethisBlockRegistry} spec={sample.front} />
  ));
  container.style.colorScheme = scheme;
  container.style.backgroundColor = "var(--elmethis-color-surface-raised)";
  container.style.color = "var(--elmethis-color-neutral)";
  return { container, ...within(container) };
}

test.each([
  "ListItem",
  "Heading",
  "NotionCallout",
  "BlockQuote",
  "TableCell",
  "Toggle",
  "ContentTabLabel",
])("multiline links in %s preserve word separators and line order", (type) => {
  const sample = blocks();
  const { elements } = sample.front;
  const runs = ["before", "link", "after"];
  elements.before = { type: "RichText", props: { text: "Click" } };
  elements.link = {
    type: "LinkText",
    props: { text: " here\nthen ", href: "/notes" },
  };
  elements.after = { type: "RichText", props: { text: "choose" } };
  elements.line = {
    type,
    props: type === "Heading" ? { level: 2 } : {},
    children: runs,
  };
  if (type === "ListItem") {
    elements.item = elements.line;
    elements.line = {
      type: "List",
      props: { style: "unordered" },
      children: ["item"],
    };
  } else if (type === "TableCell") {
    elements.cell = elements.line;
    elements.row = { type: "TableRow", props: {}, children: ["cell"] };
    elements.line = { type: "Table", props: {}, children: ["row"] };
  } else if (type === "Toggle") {
    elements.line = {
      type,
      props: {},
      slots: { summary: runs },
      children: ["word"],
    };
  } else if (type === "ContentTabLabel") {
    elements.label = { type, props: { value: "0" }, children: runs };
    elements.panel = {
      type: "ContentTab",
      props: { value: "0" },
      children: ["word"],
    };
    elements.line = {
      type: "ContentTabs",
      props: {},
      slots: { labels: ["label"] },
      children: ["panel"],
    };
  }
  const view = renderCard(sample);
  const first = view.getByText("Click");
  const last = view.getByText("choose");
  const range = document.createRange();
  range.setStartBefore(first);
  range.setEndAfter(last);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  try {
    expect.soft(selection.toString()).toBe("Click here\nthen choose");
  } finally {
    selection.removeAllRanges();
  }
  expect(last.getBoundingClientRect().top).toBeGreaterThan(
    first.getBoundingClientRect().top,
  );
});

test.each([390, 1200])(
  "callout content with no intrinsic width fills the available space at %i px",
  async (width) => {
    await page.viewport(width, 740);
    const sample = blocks();
    const { elements } = sample.front;
    elements.root.children = ["bookmark", "columns", "audio"].map((child) => {
      const id = `callout-${child}`;
      elements[id] = {
        type: "NotionCallout",
        props: child === "audio" ? { icon: { kind: "emoji", emoji: "♫" } } : {},
        children: [child],
      };
      return id;
    });
    elements.bookmark = {
      type: "Bookmark",
      props: { url: "https://example.test/notes", title: "Notes" },
    };
    elements.columns = {
      type: "ColumnList",
      props: {},
      children: ["left", "right"],
    };
    elements.left = { type: "Column", props: {}, children: ["line"] };
    elements.right = { type: "Column", props: {}, children: ["other"] };
    elements.other = { type: "Paragraph", props: { text: "Other column" } };
    elements.audio = {
      type: "Audio",
      props: { src: "/clip.wav", title: "Practice" },
    };
    const view = renderCard(sample);
    const audio = view.container.querySelector("audio")!;
    const context = new AudioContext();
    try {
      audio.srcObject = context.createMediaStreamDestination().stream;
      const link = view.getByRole("link");
      const text = view.getByText("Other column");
      const play = view.getByRole("button", { name: "Play" });
      for (const block of [link, text, audio.parentElement!]) {
        expect(block.getBoundingClientRect().width).toBeGreaterThan(200);
      }
      for (const control of [link, text, play]) {
        control.scrollIntoView({ block: "center" });
        expect(isCenterVisible(control)).toBe(true);
      }
    } finally {
      await context.close();
    }
  },
);

test.each([
  [2, 200, "Toggle"],
  [7, 100, "Toggle"],
  [28, 200, "Toggle"],
  [2, 200, "Toggle in callout"],
  [5, 200, "unordered"],
  [6, 200, "ordered"],
  [3, 200, "BlockQuote"],
  [5, 200, "NotionCallout"],
  [6, 200, "ContentTabs"],
] as const)(
  "nested blocks keep equations and pictures usable at depth %i and %i percent text size: %s",
  async (depth, fontSize, layout) => {
    await page.viewport(320, 740);
    const sample = blocks();
    const { elements } = sample.front;
    elements.image = {
      type: "BlockImage",
      props: { alt: "Hint", src: "/tests/anki.svg" },
    };
    elements.math = {
      type: "Katex",
      props: { expression: "a+b+c+d+e+f+g+h+i+j" },
    };
    const disclosure = layout === "Toggle" || layout === "Toggle in callout";
    if (layout === "Toggle in callout") {
      elements.line = {
        type: "NotionCallout",
        props: { icon: { kind: "emoji", emoji: "✅" } },
        children: ["hint0"],
      };
    } else elements.root.children = ["hint0"];
    for (let i = 0; i < depth; i++) {
      const last = i === depth - 1;
      const id = `hint${i}`;
      const children = last ? ["math", "image"] : [`hint${i + 1}`];
      if (disclosure) {
        elements[id] = {
          type: "Toggle",
          props: last ? { open: true } : { open: true, summary: "Hint" },
          slots: last ? { summary: ["math"] } : undefined,
          children: last ? ["image"] : children,
        };
      } else if (layout === "unordered" || layout === "ordered") {
        elements[id] = {
          type: "List",
          props: { style: layout },
          children: [`item${i}`],
        };
        elements[`item${i}`] = {
          type: "ListItem",
          props: {},
          children: ["word", ...children],
        };
      } else if (layout === "ContentTabs") {
        elements[id] = {
          type: layout,
          props: {},
          slots: { labels: [`label${i}`] },
          children: [`panel${i}`],
        };
        elements[`label${i}`] = {
          type: "ContentTabLabel",
          props: { value: "0", text: "Hint" },
        };
        elements[`panel${i}`] = {
          type: "ContentTab",
          props: { value: "0" },
          children,
        };
      } else {
        elements[id] = {
          type: layout,
          props:
            layout === "NotionCallout"
              ? { icon: { kind: "emoji", emoji: "✅" } }
              : {},
          children: ["word", ...children],
        };
      }
    }
    const style = document.documentElement.style;
    const previous = style.fontSize;
    try {
      style.fontSize = `${fontSize}%`;
      const view = renderCard(sample);
      if (layout === "Toggle in callout") {
        // Emoji widths differ by platform. Exercise a wide fallback glyph.
        view.getByRole("img", { name: "✅" }).style.width = "1.25em";
      }
      const preview = view.getByRole<HTMLImageElement>("img", { name: "Hint" });
      await preview.decode();
      const frame = view.container
        .querySelector("math")!
        .closest<HTMLElement>('[tabindex="0"]')!;
      expect
        .soft(preview.getBoundingClientRect().width)
        .toBeGreaterThanOrEqual(44);
      expect(frame.clientWidth).toBeGreaterThanOrEqual(64);
      const content = view.getByRole("region", {
        name: "Front",
      }).lastElementChild!;
      expect(content.scrollWidth).toBeLessThanOrEqual(content.clientWidth + 1);
      if (disclosure) {
        const toggle = view.container.querySelectorAll("button[aria-expanded]")[
          depth - 1
        ];
        const [left, right] = toggle.querySelectorAll("svg");
        expect(frame.getBoundingClientRect().left).toBeGreaterThanOrEqual(
          left.getBoundingClientRect().right,
        );
        expect(frame.getBoundingClientRect().right).toBeLessThanOrEqual(
          right.getBoundingClientRect().left,
        );
      }
      frame.focus();
      await userEvent.keyboard("{ArrowRight}");
      await expect.poll(() => frame.scrollLeft).toBeGreaterThan(0);
      preview.scrollIntoView({ block: "center" });
      expect(isCenterVisible(preview)).toBe(true);
      await tap(preview);
      expect(view.getByRole("dialog", { name: "Hint" })).toBeTruthy();
      await userEvent.keyboard("{Escape}");
    } finally {
      style.fontSize = previous;
    }
  },
);

test.each(["columns", "table", "disclosure", "heading"])(
  "a long sum scrolls without obscuring neighboring content in %s",
  async (layout) => {
    await page.viewport(layout === "columns" ? 1024 : 390, 740);
    const sample = blocks();
    const { elements } = sample.front;
    elements.formula = {
      type: "Katex",
      props: {
        expression: Array.from({ length: 25 }, (_, i) => i + 1).join("+"),
      },
    };
    elements.other = {
      type: "LinkText",
      props: { text: "Adjacent answer", href: "/answer" },
    };
    const disclosure = layout === "disclosure" || layout === "heading";
    if (disclosure) {
      elements.heading = { type: "Row", props: {}, children: ["formula"] };
      elements.line = {
        type: "Toggle",
        props: {},
        slots: { summary: [layout === "heading" ? "heading" : "formula"] },
        children: ["other"],
      };
    } else {
      const type = layout === "columns" ? "Column" : "TableCell";
      elements.left = { type, props: {}, children: ["formula"] };
      elements.right = { type, props: {}, children: ["other"] };
      const children = ["left", "right"];
      elements.row = { type: "TableRow", props: {}, children };
      elements.line =
        layout === "columns"
          ? { type: "ColumnList", props: {}, children }
          : { type: "Table", props: {}, children: ["row"] };
    }
    const view = renderCard(sample);
    const numbers = view.container.querySelectorAll("math mn");
    const end = numbers[numbers.length - 1];
    const neighbor = disclosure
      ? view.container.querySelector("button[aria-expanded] svg:last-child")!
      : view.getByRole("link");
    const scroller = end.closest<HTMLElement>('[tabindex="0"]')!;
    expect(scroller).not.toBeNull();
    const box = scroller.getBoundingClientRect();
    expect(numbers[0].getBoundingClientRect().left).toBeGreaterThanOrEqual(
      box.left - 1,
    );
    expect(end.getBoundingClientRect().right).toBeGreaterThan(box.right);
    // The table scrolls as a whole. Other layouts must clip the equation locally.
    expect(
      layout === "table" ? end.getBoundingClientRect().right : box.right,
    ).toBeLessThanOrEqual(neighbor.getBoundingClientRect().left);
    view.getByRole("button", { name: "Show answer" }).focus();
    await userEvent.tab({ shift: true });
    if (!disclosure) await userEvent.tab({ shift: true });
    expect(document.activeElement === scroller).toBe(true);
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => scroller.scrollLeft).toBeGreaterThan(0);
    scroller.scrollLeft = scroller.scrollWidth;
    expect(end.getBoundingClientRect().right).toBeLessThanOrEqual(
      box.right + 1,
    );
    expect(end.getBoundingClientRect().right).toBeLessThanOrEqual(
      neighbor.getBoundingClientRect().left,
    );
  },
);

test("a wide row header cannot cover a focused answer in a scrolling table", async () => {
  await page.viewport(390, 740);
  const sample = blocks();
  Object.assign(sample.front.elements, {
    line: {
      type: "Table",
      props: { hasColumnHeader: true },
      children: ["row"],
    },
    row: { type: "TableRow", props: {}, children: ["header", "cell"] },
    header: { type: "TableCell", props: {}, children: ["equation"] },
    equation: {
      type: "Katex",
      props: {
        expression: "(a+b)^5 = a^5 + 5a^4b + 10a^3b^2 + 10a^2b^3 + 5ab^4 + b^5",
      },
    },
    cell: { type: "TableCell", props: {}, children: ["answer"] },
    answer: { type: "LinkText", props: { text: "Answer", href: "/solution" } },
  });
  const view = renderCard(sample);
  const table = view.getByRole("table");
  const scroller = table.parentElement!;
  const header = view.getByRole("rowheader");
  const answer = view.getByRole("link", { name: "Answer" });
  expect(header.getBoundingClientRect().width).toBeGreaterThan(
    scroller.clientWidth,
  );
  scroller.focus();
  await userEvent.tab();
  expect(document.activeElement === answer).toBe(true);
  expect(scroller.scrollLeft).toBeGreaterThan(0);
  expect(isCenterVisible(answer)).toBe(true);
});

test.each(["light", "dark"])(
  "highlighted code retains Shiki's %s token colors and transparency",
  async (scheme) => {
    const sample = blocks();
    sample.front.elements.line = {
      type: "CodeBlock",
      props: {
        code: '// Example\nconst answer = "World";\nconsole.log(42);',
        language: "javascript",
      },
    };
    const view = renderCard(sample, scheme);
    // Wait for Shiki to replace the unhighlighted fallback.
    await view.findByText("World");
    const tokens = view.container.querySelectorAll<HTMLElement>(
      "pre.shiki span[style]",
    );
    const reference = elmethis(sample, scheme);
    await reference.findByText("World");
    const colors = (nodes: NodeListOf<Element>) =>
      Array.from(nodes, (token) => getComputedStyle(token).color);
    expect(new Set(colors(tokens)).size).toBeGreaterThan(1);
    expect(colors(tokens)).toEqual(
      colors(reference.container.querySelectorAll("pre.shiki span[style]")),
    );
  },
);

test.each([false, true])(
  "file names and code captions have room to wrap at 200 percent text size (nested: %s)",
  async (nested) => {
    await page.viewport(320, 568);
    const sample = blocks();
    const { elements } = sample.front;
    const file = { src: "/notes.pdf", name: "Review notes.pdf" };
    elements.file = { type: "File", props: file };
    elements.sized = { type: "File", props: { ...file, filesize: "1.5 MB" } };
    elements.code = {
      type: "CodeBlock",
      props: { code: "const answer = 42;", language: "javascript" },
    };
    const children = ["file", "sized", "code"];
    elements.quote = { type: "BlockQuote", props: {}, children };
    elements.root.children = nested ? ["quote"] : children;
    const style = document.documentElement.style;
    const previous = style.fontSize;
    try {
      style.fontSize = "200%";
      const view = renderCard(sample);
      const [plain, sized] = view.getAllByRole("link");
      const caption = view.getByText("javascript");
      const copy = view.getByRole("button", { name: "Copy to clipboard" });
      const dock = view.getByRole("group", { name: "Review actions" });
      for (const label of [...view.getAllByText(file.name), caption]) {
        const range = document.createRange();
        range.selectNodeContents(label);
        const lines = new Set(
          Array.from(range.getClientRects(), (rect) => rect.top),
        );
        expect.soft(lines.size, label.textContent!).toBeLessThanOrEqual(3);
      }
      expect(plain.querySelector("small")).toBeNull();
      expect(sized.querySelector("small")!.textContent).toBe("1.5 MB");
      expect(caption.getBoundingClientRect().bottom).toBeLessThan(
        view.container.querySelector("pre")!.getBoundingClientRect().top,
      );
      for (const control of [plain, sized, copy]) {
        control.scrollIntoView({ block: "center" });
        expect(isCenterVisible(control)).toBe(true);
        expect(control.getBoundingClientRect().height).toBeLessThan(
          dock.getBoundingClientRect().top,
        );
      }
    } finally {
      style.fontSize = previous;
    }
  },
);

test("a multiline code caption ends above the first source line", async () => {
  await page.viewport(375, 740);
  const sample = blocks();
  const caption = "Sample source for the long caption in a review card. "
    .repeat(3)
    .trim();
  sample.front.elements.line = {
    type: "CodeBlock",
    props: { caption, code: "const answer = 42;", language: "text" },
  };
  const view = renderCard(sample);
  const title = view.getByText(caption);
  const range = document.createRange();
  range.selectNodeContents(title);
  const source = view.container.querySelector("pre")!;
  expect(range.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    source.getBoundingClientRect().top,
  );
});

test.each(["End", "wheel"])(
  "%s over a zoomed image cannot scroll the card out from under the focused preview",
  async (input) => {
    await page.viewport(390, 740);
    const sample = blocks("Long card.\n".repeat(80));
    const { elements } = sample.front;
    elements.root.children = ["intro", "image", "line"];
    elements.intro = { type: "Paragraph", props: {}, children: ["before"] };
    elements.before = {
      type: "RichText",
      props: { text: "Before.\n".repeat(16) },
    };
    elements.image = {
      type: "BlockImage",
      props: { src: "/tests/anki.svg", alt: "Diagram" },
    };
    const view = renderCard(sample);
    const preview = view.getByRole("button", { name: "Zoom image: Diagram" });
    await preview.querySelector("img")!.decode();
    preview.scrollIntoView({ block: "center" });
    preview.focus();
    const before = window.scrollY;
    expect(before).toBeGreaterThan(0);
    await userEvent.keyboard("{Enter}");
    const dialog = view.getByRole("dialog");
    await dialog.querySelector("img")!.decode();
    if (input === "End") await userEvent.keyboard("{End}");
    else {
      const frame = window.frameElement!.getBoundingClientRect();
      const wheel = vi.fn();
      dialog.addEventListener("wheel", wheel, { once: true });
      await cdp().send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: frame.left + frame.width / 2,
        y: frame.top + frame.height / 2,
        deltaX: 0,
        deltaY: 1200,
      });
      await expect.poll(() => wheel.mock.calls.length).toBe(1);
    }
    // Native scrolling starts asynchronously, after the input event.
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement === preview).toBe(true);
    expect(window.scrollY).toBe(before);
    expect(isCenterVisible(preview)).toBe(true);
    // Verify that closing unlocks scrolling and let native End finish before teardown.
    await userEvent.keyboard("{End}");
    await expect
      .poll(
        () =>
          document.documentElement.scrollHeight -
          window.innerHeight -
          window.scrollY,
      )
      .toBeLessThanOrEqual(1);
  },
);

test("a portrait image grows on zoom and remains scrollable with Close in reach", async () => {
  await page.viewport(390, 740);
  const sample = blocks();
  sample.front.elements.line = {
    type: "BlockImage",
    props: { alt: "Portrait", src: "/tests/anki-portrait.svg" },
  };
  const view = renderCard(sample);
  const preview = view.getByRole<HTMLImageElement>("img", { name: "Portrait" });
  await preview.decode();
  // object-fit: contain can paint the actual picture narrower than its box.
  const paintedWidth = (image: HTMLImageElement) =>
    Math.min(
      image.width,
      (image.height * image.naturalWidth) / image.naturalHeight,
    );
  const before = paintedWidth(preview);
  await userEvent.click(preview);
  const dialog = view.getByRole("dialog", { name: "Portrait" });
  const enlarged = dialog.querySelector("img")!;
  await enlarged.decode();
  expect(paintedWidth(enlarged)).toBeGreaterThan(before);
  const close = view.getByRole("button", { name: "Close" });
  expect(isCenterVisible(close)).toBe(true);
  const start = enlarged.getBoundingClientRect().top;
  await userEvent.keyboard("{End}");
  await expect
    .poll(() => enlarged.getBoundingClientRect().top)
    .toBeLessThan(start);
  expect(isCenterVisible(close)).toBe(true);
  await userEvent.keyboard("{Tab}{Enter}");
  expect(view.queryByRole("dialog")).toBeNull();
});

test.each([
  [390, 100],
  [320, 200],
])(
  "audio questions wrap without hiding the last word at %i px and %i percent text size",
  async (width, fontSize) => {
    await page.viewport(width, 740);
    const sample = blocks();
    const title = "How do you pronounce the word ‘wound’?";
    sample.front.elements.line = {
      type: "Audio",
      props: { src: "/clip.wav", title },
    };
    const style = document.documentElement.style;
    const previous = style.fontSize;
    try {
      style.fontSize = `${fontSize}%`;
      const view = renderCard(sample);
      const label = view.getByText(title);
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = range.getBoundingClientRect();
      const box = label.getBoundingClientRect();
      expect(lines.right).toBeLessThanOrEqual(box.right + 1);
      expect(lines.bottom).toBeLessThanOrEqual(box.bottom + 1);
      range.setStart(label.firstChild!, title.indexOf("wound"));
      const last = range.getBoundingClientRect();
      expect(last.top).toBeGreaterThan(lines.top);
      expect(
        label.contains(
          document.elementFromPoint(last.left + 1, last.top + last.height / 2),
        ),
      ).toBe(true);
    } finally {
      style.fontSize = previous;
    }
  },
);

test.each(["light", "dark"])(
  "media captions and both audio times use Elmethis colors in %s mode",
  async (scheme) => {
    const sample = blocks();
    const { elements } = sample.front;
    elements.root.children = ["audio", "image", "video"];
    elements.audio = { type: "Audio", props: { src: "/clip.wav" } };
    elements.image = {
      type: "BlockImage",
      props: { src: "/tests/anki.svg", caption: "Image caption" },
    };
    elements.video = {
      type: "Video",
      props: { src: "/clip.webm", caption: "Video caption" },
    };
    const view = renderCard(sample, scheme);
    const context = new AudioContext();
    try {
      view.container.querySelector("audio")!.srcObject =
        context.createMediaStreamDestination().stream;
      const times = view.getAllByText("0:00");
      expect(times).toHaveLength(2);
      const captions = [
        view.getByText("Image caption"),
        view.getByText("Video caption"),
      ];
      const reference = elmethis(sample, scheme);
      reference.container.querySelector("audio")!.srcObject =
        view.container.querySelector("audio")!.srcObject;
      const color = (el: HTMLElement) => getComputedStyle(el).color;
      expect(times.map(color)).toEqual(
        reference.getAllByText("0:00").map(color),
      );
      for (const caption of captions) {
        expect(color(caption)).toBe(
          color(reference.getByText(caption.textContent!)),
        );
      }
    } finally {
      await context.close();
    }
  },
);

test.each([
  [360, 200, false],
  [320, 150, false],
  [320, 200, true],
] as const)(
  "Tab reaches each visible audio control at %i px and %i percent text size (nested: %s)",
  async (width, fontSize, nested) => {
    await page.viewport(width, 740);
    const sample = blocks();
    const { elements } = sample.front;
    elements.line = {
      type: "Audio",
      props: {
        src: "/clip.wav",
        title: "How do you pronounce the word ‘wound’?",
      },
    };
    if (nested) {
      elements.root.children = ["quote"];
      elements.quote = { type: "BlockQuote", props: {}, children: ["line"] };
    }
    const context = new AudioContext();
    const style = document.documentElement.style;
    const previous = style.fontSize;
    try {
      style.fontSize = `${fontSize}%`;
      const view = renderCard(sample);
      const audio = view.container.querySelector("audio")!;
      audio.srcObject = context.createMediaStreamDestination().stream;
      const player = audio.parentElement!;
      const before = document.createElement("button");
      view.container.prepend(before);
      before.focus();
      for (const name of [
        "Seek",
        "Back 10 seconds",
        "Play",
        "Forward 10 seconds",
        "Mute",
        "Volume",
      ]) {
        await userEvent.tab();
        const control = view.getByRole(
          name === "Seek" || name === "Volume" ? "slider" : "button",
          { name },
        );
        expect(document.activeElement === control, name).toBe(true);
        const box = player.getBoundingClientRect();
        const rect = control.getBoundingClientRect();
        expect.soft(isCenterVisible(control), name).toBe(true);
        expect.soft(rect.left, name).toBeGreaterThanOrEqual(box.left);
        expect.soft(rect.right, name).toBeLessThanOrEqual(box.right);
      }
      expect(player.scrollWidth).toBeLessThanOrEqual(player.clientWidth + 1);
    } finally {
      style.fontSize = previous;
      await context.close();
    }
  },
);

test.each([
  [390, 3],
  [390, 2],
  [320, 1],
  [1024, 3],
])(
  "audio controls remain operable at %i px (columns: %i)",
  async (width, count) => {
    await page.viewport(width, 740);
    const sample = blocks();
    const { elements } = sample.front;
    elements.audio = {
      type: "Audio",
      props: { src: "/clip.wav", title: "Practice" },
    };
    elements.root.children = ["audio"];
    if (count > 1) {
      elements.root.children = ["columns"];
      elements.columns = {
        type: "ColumnList",
        props: {},
        children: Array.from({ length: count }, (_, i) => {
          const key = `col${i}`;
          const last = i === count - 1;
          if (!last)
            elements[`text${i}`] = {
              type: "Paragraph",
              props: { text: `Example ${i}` },
            };
          elements[key] = {
            type: "Column",
            props: { widthRatio: 1 / count },
            children: [last ? "audio" : `text${i}`],
          };
          return key;
        }),
      };
    }
    const view = renderCard(sample);
    const audio = view.container.querySelector("audio")!;
    const context = new AudioContext();
    try {
      audio.srcObject = context.createMediaStreamDestination().stream;
      const button = (name: string) => view.getByRole("button", { name });
      for (const name of [
        "Play",
        "Back 10 seconds",
        "Forward 10 seconds",
        "Mute",
      ]) {
        const control = button(name);
        expect(
          isCenterVisible(control),
          `${name}: ${JSON.stringify(control.getBoundingClientRect())}`,
        ).toBe(true);
      }
      await tap(button("Play"));
      await expect.poll(() => audio.paused).toBe(false);
      const mute = button("Mute");
      const before = mute.getBoundingClientRect();
      await tap(mute);
      expect(audio.muted).toBe(true);
      const volume = view.getByRole("slider", { name: "Volume" });
      volume.focus();
      for (const animation of volume.getAnimations()) animation.finish();
      expect(isCenterVisible(volume)).toBe(true);
      // Expanding the volume slider under a second tap can change the
      // level instead of restoring it.
      await tapAt(
        before.left + before.width / 2,
        before.top + before.height / 2,
      );
      expect(audio.muted).toBe(false);
      expect(audio.volume).toBe(1);
      expect(isCenterVisible(button("Pause"))).toBe(true);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      if (count > 1 && width <= 390) {
        expect(audio.parentElement!.clientWidth).toBeGreaterThan(width * 0.8);
      }
    } finally {
      audio.pause();
      await context.close();
    }
  },
);

async function pixels(element: HTMLElement) {
  const png = await page.screenshot({ element, save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height);
}

test.each(["light", "dark"])(
  "Play and Pause paint visible icons over Elmethis's %s gradient",
  async (scheme) => {
    await page.viewport(390, 740);
    const sample = blocks();
    sample.front.elements.line = { type: "Audio", props: { src: "/clip.wav" } };
    const view = renderCard(sample, scheme);
    const audio = view.container.querySelector("audio")!;
    const context = new AudioContext();
    try {
      audio.srcObject = context.createMediaStreamDestination().stream;
      const buttons = within(view.container);
      const reference = elmethis(sample, scheme);
      reference.container.querySelector("audio")!.srcObject = audio.srcObject;
      const gradient = getComputedStyle(
        reference.getByRole("button", { name: "Play" }),
      ).backgroundImage;
      expect(gradient).not.toBe("none");
      for (const name of ["Play", "Pause"]) {
        const button = await buttons.findByRole("button", { name });
        expect.soft(getComputedStyle(button).backgroundImage).toBe(gradient);
        const icon = button.querySelector("svg")!;
        const visible = await pixels(button);
        icon.style.visibility = "hidden";
        const hidden = await pixels(button);
        icon.style.visibility = "";
        // Both the Play triangle and Pause bar cover this point. Sample the
        // very same gradient pixel with and without the icon.
        const x = Math.floor(visible.width / 2) - 3;
        const y = Math.floor(visible.height / 2);
        const start = 4 * (y * visible.width + x);
        expect
          .soft(
            pixelContrast(
              visible.data.subarray(start, start + 4),
              hidden.data.subarray(start, start + 4),
            ),
            name,
          )
          .toBeGreaterThan(1);
        button.click();
      }
    } finally {
      audio.pause();
      await context.close();
    }
  },
);

test.each(["light", "dark"])(
  "the painted audio controls use Elmethis's %s tracks, fills and thumbs",
  async (scheme) => {
    await page.viewport(390, 740);
    const sample = blocks();
    sample.front.elements.line = { type: "Audio", props: { src: "/clip.wav" } };
    const view = renderCard(sample, scheme);
    const audio = view.container.querySelector("audio")!;
    const context = new AudioContext();
    try {
      audio.srcObject = context.createMediaStreamDestination().stream;
      // Give the live stream a finite midpoint for the Seek and Volume tracks.
      using duration = vi.spyOn(audio, "duration", "get").mockReturnValue(60);
      using current = vi.spyOn(audio, "currentTime", "get").mockReturnValue(30);
      audio.volume = 0.5;
      audio.dispatchEvent(new Event("loadedmetadata"));
      audio.dispatchEvent(new Event("timeupdate"));
      await view.findByText("0:30");
      const player = audio.parentElement!;
      const frame = await pixels(player);
      const box = player.getBoundingClientRect();
      const reference = elmethis(sample, scheme);
      reference.container.querySelector("audio")!.srcObject = audio.srcObject;
      for (const name of ["Seek", "Volume"]) {
        const control = within(player).getByRole("slider", { name });
        const original = reference.getByRole("slider", { name });
        for (const token of ["primary", "primary-strong", "neutral-weak"]) {
          const prop = `--elmethis-color-${token}`;
          expect
            .soft(getComputedStyle(control).getPropertyValue(prop))
            .toBe(getComputedStyle(original).getPropertyValue(prop));
        }
        const slider = control.getBoundingClientRect();
        // The volume fill is a gradient and the thumb is a native pseudo-element.
        function sampleAt(fraction: number, dy = 0) {
          const x =
            Math.floor(slider.left + slider.width * fraction) -
            Math.floor(box.left);
          const y =
            Math.floor(slider.top + slider.height / 2 + dy) -
            Math.floor(box.top);
          const start = 4 * (y * frame.width + x);
          return frame.data.subarray(start, start + 4);
        }
        const surface = sampleAt(0.75, -8);
        const track = sampleAt(0.75);
        const filled = sampleAt(0.25);
        const thumb = sampleAt(0.5, -4); // Above the track, inside the thumb.
        const ratios = [
          pixelContrast(track, surface),
          pixelContrast(filled, track),
          pixelContrast(thumb, track),
          pixelContrast(thumb, surface),
        ];
        // All four parts must paint distinct pixels, not a custom contrast target.
        expect.soft(Math.min(...ratios), name).toBeGreaterThan(1);
      }
    } finally {
      await context.close();
    }
  },
);

test.each([375, 1024])(
  "keyboard focus paints a visible bookmark outline at %i px",
  async (width) => {
    await page.viewport(width, 700);
    const sample = blocks();
    sample.front.elements.line = {
      type: "Bookmark",
      props: { url: "https://example.test/notes", title: "Review notes" },
    };
    const view = renderCard(sample);
    const front = view.getByRole("region", { name: "Front" });
    const link = view.getByRole("link");
    view.getByRole("button", { name: "Show answer" }).focus();
    const before = new Uint32Array((await pixels(front)).data.buffer);
    await userEvent.tab({ shift: true });
    expect(link.matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(link).outlineStyle).not.toBe("none");
    // A computed outline can still be entirely clipped by the bookmark wrapper.
    const after = new Uint32Array((await pixels(front)).data.buffer);
    const changed = after.filter((pixel, i) => pixel !== before[i]).length;
    expect(changed).toBeGreaterThan(2 * link.clientWidth);
  },
);

test.each(["light", "dark"])(
  "bookmark destinations retain Elmethis color and opacity in %s mode",
  (scheme) => {
    const sample = blocks();
    const url = "https://example.test/notes";
    sample.front.elements.line = { type: "Bookmark", props: { url } };
    const view = renderCard(sample, scheme);
    const destination = view.getByText(url);
    const reference = elmethis(sample, scheme).getByText(url);
    expect(getComputedStyle(destination).color).toBe(
      getComputedStyle(reference).color,
    );
    expect(getComputedStyle(destination.parentElement!).opacity).toBe(
      getComputedStyle(reference.parentElement!).opacity,
    );
  },
);

test.each([390, 1024])(
  "a column paints the entire three-digit list marker at %i px",
  async (width) => {
    await page.viewport(width, 740);
    const sample = blocks();
    const { elements } = sample.front;
    elements.line = { type: "ColumnList", props: {}, children: ["column"] };
    elements.column = { type: "Column", props: {}, children: ["list"] };
    elements.list = {
      type: "List",
      props: { style: "ordered" },
      children: ["item"],
    };
    elements.item = { type: "ListItem", props: {}, children: ["word"] };
    const view = renderCard(sample);
    const list = view.getByRole<HTMLOListElement>("list");
    // Render the 101st marker without a hundred rows of unrelated text.
    list.start = 101;
    view.getByText("Question").style.visibility = "hidden";
    const painted = async () => {
      const data = new Uint32Array((await pixels(list)).data.buffer);
      return data.filter((pixel) => pixel !== data[0]).length;
    };
    const actual = await painted();
    // Compare against the same native marker with ample space on its left.
    list.style.paddingLeft = "5rem";
    const unclipped = await painted();
    expect(unclipped).toBeGreaterThan(0);
    expect(actual).toBe(unclipped);
  },
);

test.each([390, 1024])(
  "each mixed list item keeps only the marker of its immediate list at %i px",
  async (width) => {
    await page.viewport(width, 740);
    const sample = blocks();
    const { elements } = sample.front;
    elements.root.children = ["list0"];
    for (let i = 0; i < 7; i++) {
      elements[`list${i}`] = {
        type: "List",
        props: { style: i % 2 ? "ordered" : "unordered" },
        children: [`item${i}`],
      };
      elements[`item${i}`] = {
        type: "ListItem",
        props: {},
        children: i === 6 ? ["word"] : ["word", `list${i + 1}`],
      };
    }
    const items = renderCard(sample).getAllByRole("listitem");
    expect(items).toHaveLength(7);
    for (const item of items) {
      const ordered = item.parentElement!.tagName === "OL";
      const bullet = getComputedStyle(item, "::before");
      expect
        .soft(getComputedStyle(item).listStyleType !== "none")
        .toBe(ordered);
      expect
        .soft(bullet.content !== "none" && bullet.maskImage !== "none")
        .toBe(!ordered);
    }
  },
);

test.each(["light", "dark"])(
  "list numbers and bullets match Elmethis in %s mode",
  (scheme) => {
    const sample = blocks();
    const { elements } = sample.front;
    elements.root.children = ["ordered", "unordered"];
    for (const style of elements.root.children) {
      elements[style] = { type: "List", props: { style }, children: ["item"] };
    }
    elements.item = { type: "ListItem", props: {}, children: ["word"] };
    const view = renderCard(sample, scheme);
    const [number, bullet] = view.getAllByRole("listitem");
    const [originalNumber, originalBullet] = elmethis(
      sample,
      scheme,
    ).getAllByRole("listitem");
    expect(getComputedStyle(number, "::marker").color).toBe(
      getComputedStyle(originalNumber, "::marker").color,
    );
    expect(getComputedStyle(bullet, "::before").backgroundColor).toBe(
      getComputedStyle(originalBullet, "::before").backgroundColor,
    );
  },
);

test.each(["light", "dark"])(
  "the %s card palette paints the same pixels as standalone Elmethis",
  async (scheme) => {
    await page.viewport(1024, 740);
    const sample = paletteCard();
    const view = renderCard(sample, scheme);
    const front = view.getByRole("region", { name: "Front" });
    const card = front.querySelector<HTMLElement>(":scope > div > div")!;
    const actual = await pixels(card);
    // Match the card's subpixel origin and width for identical font rasterization.
    const rect = card.getBoundingClientRect();
    const { container } = elmethis(sample, scheme);
    Object.assign(container.style, {
      position: "fixed",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
    });
    const expected = await pixels(container);
    expect(actual.width).toBe(expected.width);
    expect(actual.height).toBe(expected.height);
    expect(
      actual.data.filter((byte, i) => byte !== expected.data[i]).length,
    ).toBe(0);
  },
);

test.for(["light", "dark"])(
  "all Notion foregrounds match Elmethis on paragraphs and inline text in %s mode",
  async (scheme, { annotate }) => {
    const sample = blocks();
    const { elements } = sample.front;
    for (const name of notionColors) {
      const color = `var(--elmethis-color-notion-${name})`;
      const paragraph = `Paragraph ${name}`;
      const inline = `Inline ${name}`;
      elements.root.children!.push(name);
      elements[name] = {
        type: "Paragraph",
        props: { color },
        children: [paragraph],
      };
      elements[paragraph] = { type: "RichText", props: { text: paragraph } };
      elements.line.children!.push(inline);
      elements[inline] = { type: "RichText", props: { text: inline, color } };
    }
    const view = renderCard(sample, scheme);
    const palette = new Set<string>();
    const ratios: string[] = [];
    const card = within(view.container);
    const reference = elmethis(sample, scheme);
    for (const name of notionColors) {
      const paragraph = card.getByText(`Paragraph ${name}`);
      const inline = card.getByText(`Inline ${name}`);
      const color = getComputedStyle(inline).color;
      expect(getComputedStyle(paragraph).color).toBe(color);
      palette.add(color);
      ratios.push(`${name} ${contrast(inline).toFixed(2)}:1`);
      expect
        .soft(color, name)
        .toBe(getComputedStyle(reference.getByText(`Inline ${name}`)).color);
    }
    expect(palette.size).toBe(notionColors.length);
    await annotate(`Text contrast on the ${scheme} card: ${ratios.join(", ")}`);
  },
);

test.each(["light", "dark"])(
  "nested %s highlights keep Elmethis foregrounds without painting the paragraph twice",
  (scheme) => {
    const sample = blocks();
    const { elements } = sample.front;
    elements.root.children = ["gray", "quote", "nested"];
    elements.gray = {
      type: "NotionCallout",
      props: { color: "gray", variant: "filled" },
      children: ["blue"],
    };
    elements.quote = { type: "BlockQuote", props: {}, children: ["yellow"] };
    elements.nested = { type: "BlockQuote", props: {}, children: ["colored"] };
    elements.colored = {
      type: "NotionCallout",
      props: { color: "yellow", variant: "filled" },
      children: ["quote"],
    };
    elements.plain = { type: "RichText", props: { text: "plain" } };
    elements.link = {
      type: "LinkText",
      props: { text: "link", href: "/notes" },
    };
    elements.code = {
      type: "RichText",
      props: { text: "code", decoration: ["code"] },
    };
    const runs = ["plain", "link", "code"];
    for (const name of notionColors) {
      runs.push(`${name}Run`);
      elements[`${name}Run`] = {
        type: "RichText",
        props: { text: name, color: `var(--elmethis-color-notion-${name})` },
      };
    }
    for (const surface of ["blue", "yellow"]) {
      elements[surface] = {
        type: "Paragraph",
        props: {
          backgroundColor: `var(--elmethis-color-notion-${surface}-surface)`,
        },
        children: runs,
      };
    }
    const view = renderCard(sample, scheme);
    const paragraphs = view.container.querySelectorAll("p");
    expect(paragraphs).toHaveLength(3);
    const original = elmethis(sample, scheme).container.querySelectorAll("p");
    const colors = (paragraph: Element) =>
      Array.from(
        paragraph.children,
        (run) => getComputedStyle(run.firstElementChild ?? run).color,
      );
    for (const [i, paragraph] of paragraphs.entries()) {
      expect(paragraph.children).toHaveLength(runs.length);
      expect(colors(paragraph)).toEqual(colors(original[i]));
      expect
        .soft(getComputedStyle(paragraph.firstElementChild!).backgroundColor)
        .toBe("rgba(0, 0, 0, 0)");
    }
  },
);

test("paragraph and inline highlights retain the original Elmethis surfaces", () => {
  const sample = blocks();
  const yellow = "var(--elmethis-color-notion-yellow-surface)";
  const pink = "var(--elmethis-color-notion-pink-surface)";
  sample.front.elements.line.props.backgroundColor = yellow;
  sample.front.elements.word.props = {
    text: "Highlighted",
    backgroundColor: pink,
  };
  const view = renderCard(sample);
  const run = view.getByText("Highlighted");
  for (const [element, surface] of [
    [run.closest("p")!, yellow],
    [run, pink],
  ] as const) {
    view.container.style.backgroundColor = surface;
    expect(getComputedStyle(element).backgroundColor).toBe(
      getComputedStyle(view.container).backgroundColor,
    );
  }
});
