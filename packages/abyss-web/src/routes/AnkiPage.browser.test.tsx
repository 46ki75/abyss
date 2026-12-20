import { ElmButton } from "@elmethis/solid";
import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import fixture from "../../../../crates/abyss-http-api-rust/tests/fixtures/anki.json";
import { blocks, card } from "../../tests/anki";
import { queue, renderAnki } from "../../tests/anki-page";
import { holdActivationKey } from "../../tests/keyboard";
import { clickThroughUpdate, tap, tapAt } from "../../tests/pointer";
import { isCenterVisible } from "../focus";

const first = card(1);
const second = card(2);
const graded = () => Response.json({ ...first, is_due: false });

function review(...responses: (Response | Promise<Response>)[]) {
  return renderReview(queue([first]), ...responses);
}

function pair(...responses: (Response | Promise<Response>)[]) {
  return renderReview(queue([first, second]), ...responses);
}

function renderReview(...responses: (Response | Promise<Response>)[]) {
  const view = renderAnki(...responses);
  view.container.className = "home home-content";
  view.container.style.paddingTop = "10rem";
  return view;
}

// Programmatic scrolling can send scrollend while a native key scroll is
// still moving. Let it settle before checking layout or unmounting the page.
async function settleScroll(scroller = document.scrollingElement!) {
  for (let stable = 0; stable < 3;) {
    const y = scroller.scrollTop;
    await new Promise(requestAnimationFrame);
    stable = scroller.scrollTop === y ? stable + 1 : 0;
  }
}

// A browser can reset its click count before our 500 ms repeat window
// ends. Keep the second click at the original point, with a fresh count.
async function repeatTap(target: HTMLElement, update: () => Promise<void>) {
  const rect = target.getBoundingClientRect();
  const clientX = Math.round(rect.left + rect.width / 2);
  const clientY = Math.round(rect.top + rect.height / 2);
  const start = Date.now() / 1000;
  await tapAt(clientX, clientY, undefined, start);
  await update();
  const click = vi.fn<(event: MouseEvent) => void>();
  document.addEventListener("click", click, { capture: true, once: true });
  try {
    await tapAt(clientX, clientY, undefined, start + 0.421);
    const [event] = click.mock.calls[0];
    expect(event.detail).toBe(1);
    return event.target as Node;
  } finally {
    document.removeEventListener("click", click, true);
  }
}

async function delayMedia(src: string) {
  const session = cdp();
  await session.send("Fetch.enable", {
    patterns: [{ urlPattern: `*${src}` }],
  });
  let active = true;
  async function release() {
    if (active) await session.send("Fetch.disable");
    active = false;
  }
  return { release, [Symbol.asyncDispose]: release };
}

// Stop the fixture before Chromium learns its intrinsic dimensions.
async function delayImage(name: string, portrait: boolean) {
  const src = `/tests/anki${portrait ? "-portrait" : ""}.svg?delayed=${name}`;
  const media = await delayMedia(src);
  return {
    ...media,
    block: { type: "BlockImage", props: { src, alt: "Delayed" } },
    async finish(image: HTMLImageElement) {
      await media.release();
      await image.decode();
    },
  };
}

const file = (name: string) => ({
  type: "File",
  props: { src: `https://files.example.test/${name}.pdf`, name },
});

test.each([
  ["Bookmarks", "New", 58],
  ["English phrases", "Toggle review required", 214],
] as const)(
  "a touch starting on %s before hydration cannot activate %s",
  async (label, name, x) => {
    await page.viewport(568, 320);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    // The prerendered link is interactive before any pointer listeners exist.
    const link = document.createElement("a");
    link.href = "#navigation";
    link.textContent = label;
    link.style.cssText = `position:absolute;left:${x - 24}px;top:80px;padding:1rem`;
    document.body.prepend(link);
    const click = vi.fn<(event: MouseEvent) => void>();
    window.addEventListener("click", click, { capture: true, once: true });
    let view: ReturnType<typeof review> | undefined;
    try {
      const y = 105;
      expect(document.elementFromPoint(x, y) === link).toBe(true);
      await tapAt(x, y, async () => {
        view = review(Response.json(blocks()), Response.json(first));
        await view.findByText("Question");
        const button = view.button(name);
        const rect = button.getBoundingClientRect();
        window.scrollBy(0, rect.top + rect.height / 2 - y);
        expect(button.contains(document.elementFromPoint(x, y))).toBe(true);
      });
      const button = view!.button(name);
      expect(button.contains(click.mock.calls[0][0].target as Node)).toBe(true);
      expect(view!.requests).toHaveLength(2);
      expect(button === document.activeElement).toBe(false);
      button.focus();
      await userEvent.keyboard("{Enter}");
      expect(view!.requests).toHaveLength(3);
    } finally {
      window.removeEventListener("click", click, true);
      view?.[Symbol.dispose]();
      link.remove();
    }
  },
);

test.each(["New", "Edit in Notion", "Toggle review required", "Refresh card"])(
  "audio errors during an attachment tap cannot activate %s",
  async (name) => {
    await page.viewport(390, 720);
    const src = `/tests/anki.svg?delayed=audio-${encodeURIComponent(name)}`;
    await using pending = await delayMedia(src);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const sample = blocks();
    const { elements } = sample.front;
    elements.root.children = ["attachment", "first", "second"];
    elements.attachment = file("Notes");
    elements.first = { type: "Audio", props: { src, title: "One" } };
    elements.second = { type: "Audio", props: { src, title: "Two" } };
    using view = review(Response.json(sample));
    const attachment = await view.findByRole("link", { name: "Notes" });
    const action =
      name === "Edit in Notion"
        ? view.getByRole("link", { name })
        : view.button(name);
    const opened: string[] = [];
    view.container.addEventListener("click", (event) => {
      const link = event.target instanceof Element && event.target.closest("a");
      if (link && !event.defaultPrevented) opened.push(link.href);
      event.preventDefault();
    });
    window.scrollTo(0, document.documentElement.scrollHeight);
    const rect = action.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = attachment.getBoundingClientRect().bottom - 8;
    expect(attachment.contains(document.elementFromPoint(x, y))).toBe(true);
    await tapAt(x, y, async () => {
      await pending.release();
      await expect.poll(() => view.queryAllByRole("alert").length).toBe(2);
      expect(
        action.contains(document.elementFromPoint(x, y)),
        JSON.stringify({ x, y, rect: action.getBoundingClientRect() }),
      ).toBe(true);
    });
    expect(view.requests).toHaveLength(2);
    expect(opened).toEqual([]);
    expect(open).not.toHaveBeenCalled();
    expect(document.activeElement === action).toBe(false);
  },
);

test.each(["attachment", "clipboard"])(
  "an image loading under a held tap cannot activate the wrong %s action",
  async (action) => {
    await page.viewport(390, 740);
    using write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    await using pending = await delayImage(action, action === "clipboard");
    const sample = blocks();
    const { elements } = sample.front;
    elements.root.children = ["image", "replacement", "original"];
    elements.image = {
      ...pending.block,
      props: { ...pending.block.props, width: 64 },
    };
    elements.replacement =
      action === "attachment"
        ? file("First")
        : { type: "CodeBlock", props: { code: "Example", language: "text" } };
    elements.original = file("Second");
    using view = review(Response.json(sample));
    const original = await view.findByRole("link", { name: "Second" });
    const replacement =
      action === "attachment"
        ? view.getByRole("link", { name: "First" })
        : view.button("Copy to clipboard");
    const image = view.getByRole<HTMLImageElement>("img", { name: "Delayed" });
    const before = original.getBoundingClientRect();
    const rect = replacement.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = before.top + before.height / 2;
    expect(
      original.contains(document.elementFromPoint(x, y)),
      JSON.stringify({ before, rect, x, y }),
    ).toBe(true);
    const opened: string[] = [];
    view.container.addEventListener("click", (event) => {
      const link = event.target instanceof Element && event.target.closest("a");
      if (link && !event.defaultPrevented) opened.push(link.href);
      event.preventDefault();
    });
    await tapAt(x, y, async () => {
      await pending.finish(image);
      expect(
        replacement.contains(document.elementFromPoint(x, y)),
        JSON.stringify({ x, y, after: replacement.getBoundingClientRect() }),
      ).toBe(true);
    });
    expect(opened).toEqual([]);
    expect(write).not.toHaveBeenCalled();
    expect(document.activeElement === replacement).toBe(false);
    replacement.focus();
    await userEvent.keyboard("{Enter}");
    if (action === "attachment")
      expect(opened).toEqual(["https://files.example.test/First.pdf"]);
    else expect(write).toHaveBeenCalledOnce();
  },
);

test.each(["link", "answer", "touch", "scrolled"])(
  "late media respects the reader's position (%s)",
  async (mode) => {
    await page.viewport(390, 740);
    await using pending = await delayImage(mode, true);
    const sample = blocks();
    const { elements } = sample.front;
    elements.image = pending.block;
    elements.link = file("Notes");
    elements.root.children = ["image", "link"];
    if (mode === "scrolled") {
      elements.root.children.push("line");
      elements.word.props.text = "Long question.\n".repeat(60);
    }
    using view = review(Response.json(sample));
    const link = await view.findByRole("link", { name: "Notes" });
    const image = view.getByRole<HTMLImageElement>("img", { name: "Delayed" });
    if (mode === "answer") await userEvent.keyboard("{Enter}");
    else if (mode === "touch") await tap(view.button("Show answer"));
    else {
      view.button("Zoom image: Delayed").focus();
      await userEvent.tab();
    }
    const target =
      mode === "answer" || mode === "touch"
        ? view.getByRole("group", { name: "Answer" })
        : link;
    expect(document.activeElement === target).toBe(true);
    expect(isCenterVisible(target)).toBe(true);
    if (mode === "scrolled")
      window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise(requestAnimationFrame);
    const scroll = window.scrollY;
    await pending.finish(image);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    expect(document.activeElement === target).toBe(true);
    if (mode === "scrolled")
      expect(window.scrollY).toBeGreaterThanOrEqual(scroll);
    else
      expect(
        isCenterVisible(target),
        JSON.stringify(target.getBoundingClientRect()),
      ).toBe(true);
  },
);

test.each(["double click", "disabled grade"])(
  "a %s during preview cannot arm a grade for Space when the queue finishes",
  async (pointer) => {
    await page.viewport(375, 667);
    const last = Promise.withResolvers<Response>();
    using view = renderReview(
      queue([first], "next"),
      Response.json(blocks("Question", "Long answer.\n".repeat(50))),
      last.promise,
      graded(),
    );
    const show = await view.findByRole("button", { name: "Show answer" });
    if (pointer === "double click") await userEvent.dblClick(show);
    else {
      await userEvent.keyboard("{Enter}");
      await tap(view.button("Correct"));
    }
    const answer = view.getByRole("group", { name: "Answer" });
    last.resolve(queue([]));
    await view.findByText("Queue: 1");
    const y = window.scrollY;
    await userEvent.keyboard(" ");
    expect(view.requests.map((request) => request.method)).toEqual([
      "GET",
      "GET",
      "GET",
    ]);
    expect(document.activeElement === answer).toBe(true);
    await expect.poll(() => window.scrollY).toBeGreaterThan(y);
    await settleScroll();
  },
);

test.each(["Correct", "New", "Toggle review required"])(
  "dragging off disabled %s cannot arm a write after pagination",
  async (name) => {
    await page.viewport(390, 844);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const last = Promise.withResolvers<Response>();
    const replaced = name === "Toggle review required";
    using view = renderReview(
      queue(replaced ? [first, second] : [first], "next"),
      Response.json(blocks()),
      last.promise,
      ...(replaced
        ? [Response.json(blocks("Second")), Response.json(blocks())]
        : []),
      Response.json(name === "New" ? second : first),
    );
    await view.findByText("Question");
    if (name === "Correct") await userEvent.keyboard("{Enter}");
    const target = view.button(name);
    expect(target.getAttribute("aria-disabled")).toBe("true");
    expect(isCenterVisible(target)).toBe(true);
    await userEvent.pointer({ target, keys: "[MouseLeft>]" });
    await userEvent.pointer({
      target: view.getByText("Question"),
      keys: "[/MouseLeft]",
    });
    last.resolve(queue(replaced ? [first] : []));
    await view.findByText(replaced ? "Second" : "Queue: 1");
    expect(view.button(name).hasAttribute("aria-disabled")).toBe(false);
    await userEvent.keyboard(" ");
    expect(view.requests.every((r) => r.method === "GET")).toBe(true);
    expect(open).not.toHaveBeenCalled();
  },
);

test.each([
  ["New", "click"],
  ["New", "drag"],
  ["Edit", "click"],
])(
  "keyboard focus on %s is disarmed by a disabled flag %s during preview",
  async (previous, gesture) => {
    await page.viewport(390, 740);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const last = Promise.withResolvers<Response>();
    using view = renderReview(
      queue([first], "next"),
      Response.json(blocks("Question\n".repeat(60))),
      last.promise,
      Response.json(second),
    );
    await view.findByRole("button", { name: "Show answer" });
    const edit = view.getByRole("link", { name: "Edit in Notion" });
    edit.focus();
    if (previous === "New") await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    const focused = previous === "New" ? view.button("New") : edit;
    expect(document.activeElement === focused).toBe(true);
    const flag = view.button("Toggle review required");
    if (gesture === "click") await tap(flag);
    else {
      await userEvent.pointer({ target: flag, keys: "[MouseLeft>]" });
      await userEvent.pointer({
        target: view.getByRole("heading", { name: "Front" }),
        keys: "[/MouseLeft]",
      });
    }
    last.resolve(queue([]));
    await view.findByText("Queue: 1");
    window.scrollTo(0, document.documentElement.scrollHeight);
    expect(isCenterVisible(focused)).toBe(false);
    expect(document.activeElement === focused).toBe(false);
    await userEvent.keyboard(previous === "New" ? " " : "{Enter}");
    expect(view.requests.every((r) => r.method === "GET")).toBe(true);
    expect(open).not.toHaveBeenCalled();
    expect(view.getByText("Answer text")).toBeTruthy();
  },
);

test.each(["New", "Toggle review required", "Refresh card"])(
  "pressing disabled %s disarms grade shortcuts on the scrolled-away preview answer",
  async (name) => {
    await page.viewport(390, 740);
    const last = Promise.withResolvers<Response>();
    using view = renderReview(
      queue([first], "next"),
      Response.json(blocks("Question\n".repeat(60))),
      last.promise,
      graded(),
    );
    await view.findByRole("button", { name: "Show answer" });
    await userEvent.keyboard("{Enter}");
    const answer = view.getByRole("group", { name: "Answer" });
    expect(document.activeElement === answer).toBe(true);
    window.scrollTo(0, 0);
    const button = view.button(name);
    expect(isCenterVisible(button)).toBe(true);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await tap(button);
    last.resolve(queue([]));
    await view.findByText("Queue: 1");
    expect(isCenterVisible(answer)).toBe(false);
    await userEvent.keyboard("s");
    expect(view.requests.map((r) => r.method)).toEqual(["GET", "GET", "GET"]);
    expect(document.activeElement === answer).toBe(false);
  },
);

test.each(["New", "Toggle review required", "Refresh card"])(
  "confirming the same preview cannot arm an offscreen %s button for Enter",
  async (name) => {
    await page.viewport(390, 740);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const last = Promise.withResolvers<Response>();
    using view = renderReview(
      queue([first], "next"),
      Response.json(blocks("Tall question.\n".repeat(70))),
      last.promise,
      Response.json(name === "Refresh card" ? blocks("Refreshed") : first),
    );
    await view.findByRole("button", { name: "Show answer" });
    view.getByRole("link", { name: "Edit in Notion" }).focus();
    await userEvent.tab({ shift: name === "New" });
    if (name === "Refresh card") await userEvent.tab();
    const button = view.button(name);
    expect(document.activeElement === button).toBe(true);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const end = new Promise<void>((resolve) =>
      window.addEventListener("scrollend", () => resolve(), { once: true }),
    );
    await userEvent.keyboard("{PageDown}");
    await end;
    expect(isCenterVisible(button)).toBe(false);
    const front = view.getByRole("heading", { name: "Front" });
    const y = front.getBoundingClientRect().top;
    last.resolve(queue([]));
    await view.findByText("Queue: 1");
    expect(front.getBoundingClientRect().top).toBeCloseTo(y, 0);
    await userEvent.keyboard("{Enter}");
    expect(view.requests.map((r) => r.method)).toEqual(["GET", "GET", "GET"]);
    expect(open).not.toHaveBeenCalled();
    expect(view.getByText("Answer text")).toBeTruthy();
  },
);

test.each([" ", "{Enter}", "s"])(
  "confirming a preview cannot arm a grade scrolled out of its dock for %j",
  async (key) => {
    await page.viewport(568, 320);
    const root = document.documentElement;
    const previous = root.style.fontSize;
    using restore = {
      [Symbol.dispose]() {
        root.style.fontSize = previous;
      },
    };
    root.style.fontSize = "32px";
    const last = Promise.withResolvers<Response>();
    using view = renderReview(
      queue([first], "next"),
      Response.json(blocks()),
      last.promise,
      graded(),
    );
    await view.findByText("Question");
    await userEvent.keyboard("{Enter}");
    const dock = view.getByRole("group", { name: "Review actions" });
    const grade = view.button("Correct");
    view.button("Lucky").focus();
    await userEvent.tab();
    expect(document.activeElement === grade).toBe(true);
    expect(grade.getAttribute("aria-disabled")).toBe("true");
    dock.scrollTop = 0;
    expect(isCenterVisible(grade)).toBe(false);
    last.resolve(queue([]));
    await view.findByText("Queue: 1");
    expect(grade.hasAttribute("aria-disabled")).toBe(false);
    await userEvent.keyboard(key);
    expect(view.requests.map((r) => r.method)).toEqual(["GET", "GET", "GET"]);
    expect(document.activeElement === grade).toBe(false);
  },
);

test("confirming a preview keeps a visible grade available to the keyboard", async () => {
  await page.viewport(390, 740);
  const last = Promise.withResolvers<Response>();
  using view = renderReview(
    queue([first], "next"),
    Response.json(blocks()),
    last.promise,
    graded(),
  );
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}");
  view.button("Lucky").focus();
  await userEvent.tab();
  const grade = view.button("Correct");
  expect(grade.getAttribute("aria-disabled")).toBe("true");
  last.resolve(queue([]));
  await view.findByText("Queue: 1");
  expect(document.activeElement === grade).toBe(true);
  expect(isCenterVisible(grade)).toBe(true);
  await userEvent.keyboard(" ");
  await view.findByText("Review complete.");
  expect(await view.requests[3].json()).toEqual({ rating: 4 });
});

test.each(["New", "Toggle review required", "Correct"])(
  "finishing validation mid-scroll cannot arm a hidden %s for Space",
  async (name) => {
    const grade = name === "Correct";
    if (grade) await page.viewport(568, 320);
    else await page.viewport(390, 740);
    const root = document.documentElement;
    const size = root.style.fontSize;
    using restore = {
      [Symbol.dispose]() {
        root.style.fontSize = size;
      },
    };
    if (grade) root.style.fontSize = "32px";
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const last = Promise.withResolvers<Response>();
    using view = renderReview(
      queue([first], "next"),
      Response.json(blocks("Question\n".repeat(60))),
      last.promise,
      grade ? graded() : Response.json(first),
    );
    await view.findByRole("button", { name: "Show answer" });
    if (grade) {
      await userEvent.keyboard("{Enter}");
      view.button("Lucky").focus();
    } else {
      view.getByRole("link", { name: "Edit in Notion" }).focus();
    }
    await userEvent.tab({ shift: name === "New" });
    const button = view.button(name);
    expect(document.activeElement === button).toBe(true);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const dock = view.getByRole("group", { name: "Review actions" });
    if (grade) dock.scrollTop = dock.scrollHeight;
    else window.scrollTo(0, 0);
    await new Promise(requestAnimationFrame);
    expect(isCenterVisible(button)).toBe(true);
    const target = grade ? dock : window;
    target.addEventListener("scroll", () => last.resolve(queue([])), {
      once: true,
    });
    await userEvent.keyboard(grade ? "{PageUp}" : "{PageDown}");
    await view.findByText("Queue: 1");
    await settleScroll(grade ? dock : undefined);
    expect(isCenterVisible(button)).toBe(false);
    await userEvent.keyboard(" ");
    await settleScroll();
    expect(view.requests.map((r) => r.method)).toEqual(["GET", "GET", "GET"]);
    expect(open).not.toHaveBeenCalled();
    expect(document.activeElement === button).toBe(false);
  },
);

test.each(["moved", "revised"])(
  "a %s preview cannot leave keyboard focus on the replacement card's flag",
  async (change) => {
    await page.viewport(390, 740);
    const last = Promise.withResolvers<Response>();
    const moved = change === "moved";
    const long = "Tall question.\n".repeat(70);
    using view = renderReview(
      queue(moved ? [first, card(2, false)] : [first], "next"),
      Response.json(blocks(`Preview\n${long}`)),
      last.promise,
      Response.json(blocks(`Replacement\n${long}`)),
      Response.json({ ...(moved ? second : first), is_review_required: true }),
    );
    await view.findByText(/Preview/);
    view.getByRole("link", { name: "Edit in Notion" }).focus();
    await userEvent.tab();
    const flag = view.button("Toggle review required");
    expect(document.activeElement === flag).toBe(true);
    const scrolled = new Promise<void>((resolve) => {
      window.addEventListener("scrollend", () => resolve(), { once: true });
    });
    await userEvent.keyboard("{PageDown}");
    await scrolled;
    expect(isCenterVisible(flag)).toBe(false);
    last.resolve(
      queue([
        moved
          ? first
          : { ...card(1, false), updated_at: "2026-01-02T00:00:00Z" },
      ]),
    );
    await view.findByText(/Replacement/);
    const warningVisible = isCenterVisible(view.getByText("Not due yet"));
    const frontVisible = isCenterVisible(
      view.getByRole("heading", { name: "Front" }),
    );
    await userEvent.keyboard(" ");
    expect(view.requests.map((r) => r.method)).toEqual([
      "GET",
      "GET",
      "GET",
      "GET",
    ]);
    expect(warningVisible).toBe(true);
    expect(frontVisible).toBe(true);
    expect(view.getByText("Answer text")).toBeTruthy();
  },
);

test.each(["New", "Toggle review required"])(
  "a double tap on displaced preview text cannot activate %s on the replacement",
  async (name) => {
    await page.viewport(390, 740);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const last = Promise.withResolvers<Response>();
    using view = renderReview(
      queue([first, second], "next"),
      Response.json(
        blocks(
          "Question",
          "A long preview answer fills the screen.\n".repeat(60),
        ),
      ),
      last.promise,
      Response.json(blocks("Replacement")),
      Response.json(
        name === "New" ? card(3) : { ...second, is_review_required: true },
      ),
    );
    await view.findByText("Question");
    const button = view.button(name);
    const { left, width, top, height } = button.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    await userEvent.keyboard("{Enter}");
    const text = view.getByText(/A long preview/);
    expect(text.contains(document.elementFromPoint(x - 24, y))).toBe(true);
    const start = Date.now() / 1000;
    await tapAt(x - 24, y, undefined, start);
    last.resolve(queue([first]));
    await view.findByText("Replacement");
    expect(text.isConnected).toBe(false);
    expect(button.contains(document.elementFromPoint(x, y))).toBe(true);
    await tapAt(x, y, undefined, start + 0.165);
    expect(view.requests.map((request) => request.method)).toEqual([
      "GET",
      "GET",
      "GET",
      "GET",
    ]);
    expect(open).not.toHaveBeenCalled();
    expect(document.activeElement === button).toBe(false);
    await tapAt(x, y, undefined, start + 0.8);
    expect(view.requests.at(-1)?.method).toBe(
      name === "New" ? "POST" : "PATCH",
    );
  },
);

test("a second tap drifting from disabled Incorrect cannot grade Correct after validation", async () => {
  await page.viewport(390, 740);
  const last = Promise.withResolvers<Response>();
  using view = renderReview(
    queue([first], "next"),
    Response.json(blocks()),
    last.promise,
    graded(),
  );
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}");
  const wrong = view.button("Incorrect");
  const { left, width, bottom } = wrong.getBoundingClientRect();
  const x = left + width / 2;
  const y = bottom - 8;
  expect(wrong.getAttribute("aria-disabled")).toBe("true");
  expect(wrong.contains(document.elementFromPoint(x, y))).toBe(true);
  const start = Date.now() / 1000;
  await tapAt(x, y, undefined, start);
  last.resolve(queue([]));
  await view.findByText("Queue: 1");
  expect(wrong.hasAttribute("aria-disabled")).toBe(false);
  expect(
    view.button("Correct").contains(document.elementFromPoint(x, y + 24)),
  ).toBe(true);
  await tapAt(x, y + 24, undefined, start + 0.165);
  expect(view.requests.map((r) => r.method)).toEqual(["GET", "GET", "GET"]);
  await tapAt(x, y + 24, undefined, start + 0.8);
  expect(await view.requests[3].json()).toEqual({ rating: 4 });
});

test.each(["Toggle review required", "New", "Correct"])(
  "dragging off a repeated press on newly enabled %s cannot arm a write",
  async (name) => {
    await page.viewport(390, 740);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const last = Promise.withResolvers<Response>();
    const grade = name === "Correct";
    using view = renderReview(
      queue(grade ? [first] : [first, second], "next"),
      Response.json(blocks()),
      last.promise,
      ...(grade ? [] : [Response.json(blocks("Second"))]),
      grade ? graded() : Response.json(second),
    );
    await view.findByText("Question");
    if (grade) await userEvent.keyboard("{Enter}");
    const target = view.button(name);
    expect(target.getAttribute("aria-disabled")).toBe("true");
    expect(isCenterVisible(target)).toBe(true);
    await tap(target);
    last.resolve(queue(grade ? [] : [first]));
    await view.findByText(grade ? "Queue: 1" : "Second");
    expect(target.hasAttribute("aria-disabled")).toBe(false);
    await userEvent.pointer({ target, keys: "[MouseLeft>]" });
    await userEvent.pointer({
      target: view.getByRole("heading", { name: "Front" }),
      keys: "[/MouseLeft]",
    });
    await userEvent.keyboard("{Enter}");
    expect(view.requests.every((request) => request.method === "GET")).toBe(
      true,
    );
    expect(open).not.toHaveBeenCalled();
    expect(view.getByText("Answer text")).toBeTruthy();
  },
);

test("finishing the queue during a held tap never submits a preview grade", async () => {
  await page.viewport(390, 740);
  const last = Promise.withResolvers<Response>();
  using view = renderReview(
    queue([first], "next"),
    Response.json(blocks()),
    last.promise,
    Response.json(blocks("Second")),
    graded(),
  );
  const reveal = await view.findByRole<HTMLButtonElement>("button", {
    name: "Show answer",
  });
  expect(isCenterVisible(reveal)).toBe(true);
  await userEvent.keyboard("{Enter}");
  const answer = view.getByText("Answer text");
  const grade = view.button("Correct");
  await tap(grade, async () => {
    last.resolve(queue([second]));
    await expect.poll(() => view.requests.length).toBe(4);
    expect(grade.getAttribute("aria-disabled")).toBe("true");
  });
  await view.findByText("Queue: 2");
  expect(view.getByText("Answer text")).toBe(answer);
  expect(view.requests.every((r) => r.method === "GET")).toBe(true);
  expect(grade.hasAttribute("aria-disabled")).toBe(false);
  grade.focus();
  await userEvent.keyboard("{Enter}");
  await view.findByText("Second");
  expect(view.requests.map((r) => r.method)).toEqual([
    "GET",
    "GET",
    "GET",
    "GET",
    "POST",
  ]);
});

test("a quick tap far from the reveal point can intentionally grade Confident", async () => {
  await page.viewport(390, 740);
  using view = pair(
    Response.json(blocks()),
    Response.json(blocks("Second")),
    graded(),
  );
  const show = await view.findByRole("button", { name: "Show answer" });
  const rect = show.getBoundingClientRect();
  const y = rect.top + rect.height / 2;
  const start = Date.now() / 1000;
  await tapAt(rect.left + 24, y, undefined, start);
  const x = rect.right - 24;
  expect(
    view.button("Confident").contains(document.elementFromPoint(x, y)),
  ).toBe(true);
  await tapAt(x, y, undefined, start + 0.41);
  expect(view.requests).toHaveLength(4);
  expect(await view.requests[3].json()).toEqual({ rating: 5 });
  await view.findByText("Second");
});

test("a second tap just above Show answer cannot grade Incorrect", async () => {
  await page.viewport(390, 740);
  using view = review(
    Response.json(blocks()),
    graded(),
    Response.json(blocks("Second")),
  );
  const show = await view.findByRole("button", { name: "Show answer" });
  const rect = show.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + 4;
  const start = Date.now() / 1000;
  await tapAt(x, y, undefined, start);
  expect(
    view.button("Incorrect").contains(document.elementFromPoint(x, y - 24)),
  ).toBe(true);
  await tapAt(x, y - 24, undefined, start + 0.165);
  expect(view.requests).toHaveLength(2);
  expect(view.getByRole("group", { name: "Answer" })).toBe(
    document.activeElement,
  );
});

test("a second tap on the original disclosure still closes it", async () => {
  using view = review(Response.json(fixture));
  const hint = await view.findByRole("button", { name: "Hint" });
  await tap(hint);
  expect(hint.getAttribute("aria-expanded")).toBe("true");
  await tap(hint);
  expect(hint.getAttribute("aria-expanded")).toBe("false");
});

test("a second tap on a grade cannot copy code from the next card", async () => {
  await page.viewport(390, 778);
  using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const sample = blocks();
  sample.front.elements.root.children = Array.from({ length: 12 }, (_, i) => {
    const id = `code${i}`;
    sample.front.elements[id] = {
      type: "CodeBlock",
      props: { language: "text", code: `Example ${i}` },
    };
    return id;
  });
  using view = pair(Response.json(blocks()), Response.json(sample), graded());
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}");
  const grade = view.button("Almost").getBoundingClientRect();
  const x = grade.right - 31;
  const y = grade.top + grade.height / 2;
  const start = Date.now() / 1000;
  await tapAt(x, y, undefined, start);
  const buttons = await view.findAllByRole("button", {
    name: "Copy to clipboard",
  });
  const copy = document.elementFromPoint(x, y)!.closest("button")!;
  expect(buttons.includes(copy)).toBe(true);
  await tapAt(x, y, undefined, start + 0.16);
  expect(write).not.toHaveBeenCalled();
  copy.focus();
  await userEvent.keyboard("{Enter}");
  expect(write).toHaveBeenCalledOnce();
});

test.each(["New", "Show answer"])(
  "a displaced double tap within %s cannot create twice or submit a grade",
  async (name) => {
    await page.viewport(390, 740);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const create = name === "New";
    using view = review(
      Response.json(blocks()),
      create ? Response.json(card(3), { status: 201 }) : graded(),
      create
        ? Response.json(card(4), { status: 201 })
        : Response.json(blocks("Second")),
    );
    await view.findByText("Question");
    const rect = view.button(name).getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const start = Date.now() / 1000;
    await tapAt(x - 12, y, undefined, start);
    if (create) await view.findByText(/Card created/);
    else
      expect(
        view.button("Correct").contains(document.elementFromPoint(x + 12, y)),
      ).toBe(true);
    await tapAt(x + 12, y, undefined, start + 0.165);
    expect(view.requests).toHaveLength(create ? 3 : 2);
    expect(open).toHaveBeenCalledTimes(create ? 1 : 0);
  },
);

test.each(["editor", "attachment"])(
  "a double tap on a grade cannot open the next card's %s",
  async (kind) => {
    const loading = kind === "editor";
    if (loading) await page.viewport(480, 320);
    else await page.viewport(390, 740);
    const response = Promise.withResolvers<Response>();
    const sample = blocks();
    sample.front.elements.line = {
      type: "File",
      props: {
        src: "https://files.example.test/example.pdf",
        name: "Sample PDF",
      },
    };
    // A second card with several attachments extends behind the old grade row.
    sample.front.elements.root.children = Array.from({ length: 11 }, (_, i) => {
      const key = `file${i}`;
      sample.front.elements[key] = sample.front.elements.line;
      return key;
    });
    using view = pair(
      Response.json(blocks()),
      loading ? response.promise : Response.json(sample),
      graded(),
    );
    await view.findByText("Question");
    await userEvent.keyboard("{Enter}");
    const button = view.button(loading ? "Forgetful" : "Incorrect");
    const rect = button.getBoundingClientRect();
    const x = loading
      ? view
          .getByRole("link", { name: "Edit in Notion" })
          .getBoundingClientRect().left + 18
      : rect.left + rect.width / 2;
    const y = rect.top + 16;
    const start = Date.now() / 1000;
    await tapAt(x, y, undefined, start);
    if (loading) await view.findByText("Loading card…");
    const links = await view.findAllByRole("link", {
      name: loading ? "Edit in Notion" : "Sample PDF",
    });
    const link = document.elementFromPoint(x, y)!.closest("a")!;
    expect(links.includes(link)).toBe(true);
    const activated: boolean[] = [];
    function intercept(event: MouseEvent) {
      if (event.target instanceof Node && link.contains(event.target))
        activated.push(!event.defaultPrevented);
      event.preventDefault();
    }
    window.addEventListener("click", intercept);
    try {
      await tapAt(x, y, undefined, start + 0.165);
      link.focus();
      await userEvent.keyboard("{Enter}");
      expect(activated).toEqual([false, true]);
    } finally {
      window.removeEventListener("click", intercept);
      if (loading) response.resolve(Response.json(sample));
    }
  },
);

test.each(["Refresh Anki queue", "Refresh card", "Bookmarks"])(
  "a second tap after dismissing zoom cannot activate %s or clear an uncertain grade",
  async (name) => {
    await page.viewport(390, 740);
    const sample = blocks("Question", "Long answer.\n".repeat(40));
    sample.front.elements.line = {
      type: "BlockImage",
      props: { src: "/tests/anki.svg", alt: "Diagram", width: 64, height: 64 },
    };
    const queueRefresh = name === "Refresh Anki queue";
    using view = review(
      Response.json(sample),
      new Response(null, { status: 500 }),
      ...(queueRefresh ? [queue([first])] : []),
      Response.json(blocks("Refreshed")),
    );
    const nav = document.createElement("a");
    nav.href = "/";
    nav.textContent = "Bookmarks";
    const navigate = vi.fn();
    nav.addEventListener("click", (event) => {
      if (!event.defaultPrevented) navigate();
      event.preventDefault();
    });
    view.container.prepend(nav);
    await view.findByRole("button", { name: "Show answer" });
    await userEvent.keyboard("{Enter}s");
    const warning = await view.findByRole("alert");
    const target = name === "Bookmarks" ? nav : view.button(name);
    view.button("Zoom image: Diagram").focus();
    await userEvent.keyboard("{Enter}");
    const dialog = await view.findByRole<HTMLDialogElement>("dialog");
    await dialog.querySelector("img")!.decode();
    window.scrollBy(0, target.getBoundingClientRect().top - 78);
    const rect = target.getBoundingClientRect();
    const x = rect.left + rect.width / 2,
      y = rect.top + rect.height / 2;
    expect(document.elementFromPoint(x, y) === dialog).toBe(true);
    const secondTap = await repeatTap(target, async () => {
      expect(dialog.open).toBe(false);
      expect(target.contains(document.elementFromPoint(x, y))).toBe(true);
    });
    expect(target.contains(secondTap)).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    expect(view.requests).toHaveLength(3);
    expect(warning.isConnected).toBe(true);
    expect(view.button("New").getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement === target).toBe(false);
    target.focus();
    await userEvent.keyboard("{Enter}");
    if (target === nav) expect(navigate).toHaveBeenCalledOnce();
    else await view.findByText("Refreshed");
  },
);

test.each([0, 28])(
  "rapidly opening and dismissing a zoom protects the next tap with %ipx drift",
  async (drift) => {
    await page.viewport(390, 740);
    const sample = blocks();
    sample.back.elements.line = {
      type: "BlockImage",
      props: { src: "/tests/anki-portrait.svg", alt: "Diagram" },
    };
    using view = review(Response.json(sample), graded());
    await view.findByText("Question");
    await userEvent.keyboard("{Enter}");
    const preview = view.getByRole<HTMLImageElement>("img", {
      name: "Diagram",
    });
    await preview.decode();
    preview.scrollIntoView({ block: "center" });
    const dock = view.getByRole("group", { name: "Review actions" });
    const grade = view.button("Incorrect");
    const x = 195;
    const y = dock.getBoundingClientRect().top - 6;
    expect(document.elementFromPoint(x, y) === preview).toBe(true);
    const start = Date.now() / 1000;
    await tapAt(x, y, undefined, start);
    const dialog = view.getByRole<HTMLDialogElement>("dialog");
    const image = dialog.querySelector("img")!;
    await image.decode();
    expect(document.elementFromPoint(x, y) === image).toBe(true);
    await tapAt(x, y, undefined, start + 0.16);
    expect(dialog.open).toBe(false);
    expect(
      (drift ? grade : preview).contains(
        document.elementFromPoint(x, y + drift),
      ),
    ).toBe(true);
    await tapAt(x, y + drift, undefined, start + 0.325);
    expect(view.requests.map((r) => r.method)).toEqual(["GET", "GET"]);
    expect(dialog.open).toBe(false);
    expect(document.activeElement === grade).toBe(false);
  },
);

test.each(["Close", "image", "backdrop"])(
  "repeated taps on the dialog's %s cannot grade the card underneath",
  async (target) => {
    await page.viewport(390, 740);
    const sample = blocks();
    sample.back.elements.line = {
      type: "BlockImage",
      props: {
        src:
          target === "backdrop"
            ? "/tests/anki.svg"
            : "/tests/anki-portrait.svg",
        alt: "Diagram",
      },
    };
    using view = review(
      Response.json(sample),
      graded(),
      Response.json(blocks("Second")),
    );
    await view.findByText("Question");
    await userEvent.keyboard("{Enter}");
    const grade = view.button(target === "Close" ? "Confident" : "Incorrect");
    const rect = grade.getBoundingClientRect();
    const preview = view.getByRole<HTMLImageElement>("img", {
      name: "Diagram",
    });
    await preview.decode();
    preview.scrollIntoView({ block: "center" });
    expect(isCenterVisible(preview)).toBe(true);
    await tap(preview);
    const dialog = view.getByRole<HTMLDialogElement>("dialog");
    const image = dialog.querySelector("img")!;
    await image.decode();
    if (target === "Close") {
      const next = await repeatTap(view.button("Close"), async () => {
        expect(dialog.open).toBe(false);
      });
      expect(grade.contains(next)).toBe(true);
    } else {
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      expect(
        document.elementFromPoint(x - 12, y) ===
          (target === "image" ? image : dialog),
      ).toBe(true);
      const start = Date.now() / 1000;
      await tapAt(x - 12, y, undefined, start);
      expect(dialog.open).toBe(false);
      expect(grade.contains(document.elementFromPoint(x + 12, y))).toBe(true);
      await tapAt(x + 12, y, undefined, start + 0.165);
    }
    expect(view.requests).toHaveLength(2);
    expect(document.activeElement === grade).toBe(false);
  },
);

test("a repeated tap on a disabled flag cannot update a replacement card", async () => {
  await page.viewport(390, 740);
  const refreshing = Promise.withResolvers<Response>();
  using view = review(
    Response.json(blocks()),
    refreshing.promise,
    Response.json(blocks("Second")),
    Response.json({ ...second, is_review_required: true }),
  );
  await view.findByText("Question");
  await userEvent.click(view.button("Refresh Anki queue"));
  const flag = view.button("Toggle review required");
  expect(flag.getAttribute("aria-disabled")).toBe("true");
  const next = await repeatTap(flag, async () => {
    refreshing.resolve(queue([second]));
    await view.findByText("Second");
  });
  expect(view.button("Toggle review required").contains(next)).toBe(true);
  expect(view.requests.map((r) => r.method)).toEqual([
    "GET",
    "GET",
    "GET",
    "GET",
  ]);
});

test("tapping New while it is disabled shields the completed request from a second tap", async () => {
  using open = vi.spyOn(window, "open").mockReturnValue(null);
  const pending = Promise.withResolvers<Response>();
  using view = review(
    Response.json(blocks()),
    pending.promise,
    Response.json(card(4), { status: 201 }),
  );
  await view.findByText("Question");
  const create = view.button("New");
  create.focus();
  await userEvent.keyboard("{Enter}");
  expect(create.getAttribute("aria-disabled")).toBe("true");
  const next = await repeatTap(create, async () => {
    pending.resolve(Response.json(card(3), { status: 201 }));
    await view.findByText(/Card created/);
  });
  expect(create.contains(next)).toBe(true);
  expect(view.requests).toHaveLength(3);
  expect(open).toHaveBeenCalledOnce();
});

test("a repeat click on Incorrect cannot flag a card whose content failed to load", async () => {
  await page.viewport(480, 320);
  using view = pair(
    Response.json(blocks()),
    new Response(null, { status: 500 }),
    graded(),
    new Response(null, { status: 500 }),
    Response.json({ ...second, is_review_required: true }),
  );
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}");
  const incorrect = view.button("Incorrect");
  const firstPress = incorrect.getBoundingClientRect();
  const x =
    view.button("Toggle review required").getBoundingClientRect().left + 22;
  const y = firstPress.top + 16;
  await userEvent.click(incorrect, {
    position: { x: x - firstPress.left, y: 16 },
  });
  await view.findByRole("alert");
  const flag = view.button("Toggle review required");
  const rect = flag.getBoundingClientRect();
  expect(
    flag.contains(document.elementFromPoint(x, y)),
    JSON.stringify({ firstPress, rect, x, y }),
  ).toBe(true);
  await userEvent.click(flag, {
    position: { x: x - rect.left, y: y - rect.top },
  });
  expect(document.activeElement === flag).toBe(false);
  expect(view.requests.map((r) => r.method)).toEqual([
    "GET",
    "GET",
    "GET",
    "POST",
    "GET",
  ]);
});

test.each(["load", "rotation"])(
  "the dock keeps a keyboard-focused New visible on %s",
  async (phase) => {
    const rotate = phase === "rotation";
    if (rotate) await page.viewport(320, 568);
    else await page.viewport(568, 260);
    const response = Promise.withResolvers<Response>();
    using view = review(response.promise);
    view.container.style.paddingTop = "9rem";
    const create = await view.findByRole("button", { name: "New" });
    if (rotate) {
      response.resolve(Response.json(blocks()));
      await view.findByText("Question");
    }
    view.button("Refresh Anki queue").focus();
    await userEvent.tab();
    expect(document.activeElement === create).toBe(true);
    expect(isCenterVisible(create)).toBe(true);
    if (rotate) await page.viewport(568, 260);
    else {
      response.resolve(Response.json(blocks()));
      await view.findByText("Question");
    }
    await expect.poll(() => isCenterVisible(create)).toBe(true);
    expect(document.activeElement === create).toBe(true);
  },
);

test("a failed queue refresh cannot move a focused New behind the grade dock", async () => {
  await page.viewport(320, 256);
  const pending = Promise.withResolvers<Response>();
  using view = review(Response.json(blocks()), pending.promise);
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}");
  const refresh = view.button("Refresh Anki queue");
  refresh.focus();
  await userEvent.keyboard("{Enter}{Tab}");
  const create = view.button("New");
  expect(document.activeElement === create).toBe(true);
  expect(
    isCenterVisible(create),
    JSON.stringify(create.getBoundingClientRect()),
  ).toBe(true);
  pending.resolve(new Response(null, { status: 500 }));
  await view.findByRole("alert");
  expect(create.hasAttribute("aria-disabled")).toBe(false);
  expect(document.activeElement === create).toBe(true);
  expect(
    isCenterVisible(create),
    JSON.stringify(create.getBoundingClientRect()),
  ).toBe(true);
});

test.each(["New", "Refresh card"])(
  "%s shows the result above the landscape grade dock without dropping focus",
  async (name) => {
    await page.viewport(844, 390);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const create = name === "New";
    using view = review(
      Response.json(blocks()),
      create
        ? Response.json(card(3), { status: 201 })
        : new Response(null, { status: 500 }),
    );
    await view.findByText("Question");
    await userEvent.keyboard("{Enter}");
    const button = view.button(name);
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "end" });
    expect(isCenterVisible(button)).toBe(true);
    await userEvent.keyboard("{Enter}");
    const feedback = create
      ? await view.findByRole("link", { name: "Open new card in Notion" })
      : await view.findByRole("alert");
    expect(document.activeElement === button).toBe(true);
    expect(isCenterVisible(button)).toBe(true);
    expect(
      isCenterVisible(feedback),
      JSON.stringify(feedback.getBoundingClientRect()),
    ).toBe(true);
  },
);

test.each(["New", "Refresh card"])(
  "delayed %s feedback keeps a focused card link above the grade dock",
  async (name) => {
    await page.viewport(844, 390);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const pending = Promise.withResolvers<Response>();
    using view = review(Response.json(fixture), pending.promise);
    const link = await view.findByRole("link", { name: "Details" });
    await userEvent.keyboard("{Enter}");
    view.button(name).focus();
    await userEvent.keyboard("{Enter}");
    link.focus();
    link.scrollIntoView({ block: "end" });
    expect(isCenterVisible(link)).toBe(true);
    pending.resolve(
      name === "New"
        ? Response.json(card(3), { status: 201 })
        : new Response(null, { status: 500 }),
    );
    await view.findByRole(name === "New" ? "status" : "alert");
    expect(document.activeElement === link).toBe(true);
    expect(
      isCenterVisible(link),
      JSON.stringify(link.getBoundingClientRect()),
    ).toBe(true);
  },
);

test("a queue error does not undo intentional scrolling away from New", async () => {
  await page.viewport(390, 600);
  const pending = Promise.withResolvers<Response>();
  using view = review(
    Response.json(blocks("Long question.\n".repeat(80))),
    pending.promise,
  );
  await view.findByRole("button", { name: "Show answer" });
  view.button("Refresh Anki queue").focus();
  await userEvent.keyboard("{Enter}{Tab}");
  expect(document.activeElement === view.button("New")).toBe(true);
  window.scrollTo(0, document.documentElement.scrollHeight);
  await new Promise(requestAnimationFrame);
  const y = window.scrollY;
  expect(isCenterVisible(view.button("New"))).toBe(false);
  pending.resolve(new Response(null, { status: 500 }));
  await view.findByRole("alert");
  expect(window.scrollY).toBeGreaterThanOrEqual(y);
});

test("the image dialog blocks both reveal and grade shortcuts", async () => {
  await page.viewport(600, 720);
  const example = blocks();
  example.front.elements.line = {
    type: "BlockImage",
    props: { src: "/tests/anki.svg", alt: "Diagram", width: 64, height: 64 },
  };
  using view = review(
    Response.json(example),
    graded(),
    Response.json(blocks("Second")),
  );
  const image = await view.findByRole<HTMLImageElement>("img", {
    name: "Diagram",
  });
  await image.decode();
  await userEvent.click(image);
  const dialog = await view.findByRole<HTMLDialogElement>("dialog");
  await userEvent.keyboard("{Enter}s");
  expect(view.requests).toHaveLength(2);
  expect(view.queryByText("Answer text")).toBeNull();
  await userEvent.click(dialog.querySelector("img")!);
  await expect.poll(() => dialog.open).toBe(false);
  expect(document.activeElement).toBe(view.button("Zoom image: Diagram"));
  view.button("Show answer").focus();
  await userEvent.keyboard("{Enter}");
  expect(view.getByText("Answer text")).toBeTruthy();
});

test.each(["light", "dark"])(
  "Anki controls retain Elmethis's %s colors and keyboard focus indicators",
  async (scheme) => {
    const sample = structuredClone(fixture);
    Object.assign(sample.front.elements, {
      audio: { type: "Audio", props: { src: "/tests/anki.svg" } },
    });
    sample.front.elements.root.children.push("audio");
    using view = review(
      Response.json(sample),
      Response.json({ ...first, is_review_required: true }),
    );
    view.container.style.colorScheme = scheme;
    const show = await view.findByRole("button", { name: "Show answer" });
    const create = view.button("New");
    const { container } = render(() => (
      <>
        <ElmButton>Normal</ElmButton>
        <ElmButton primary>Primary</ElmButton>
      </>
    ));
    container.style.colorScheme = scheme;
    const [normal, primary] = container.querySelectorAll("button");
    const appearance = (button: HTMLElement) => {
      const { color, backgroundColor } = getComputedStyle(button);
      return { color, backgroundColor };
    };
    function token(name: string) {
      container.style.color = `var(--elmethis-color-${name})`;
      return getComputedStyle(container).color;
    }
    function focus(button: HTMLElement) {
      button.focus();
      expect(button.matches(":focus-visible")).toBe(true);
      expect(getComputedStyle(button).outlineStyle).not.toBe("none");
    }
    expect.soft(appearance(create)).toEqual(appearance(normal));
    expect.soft(appearance(show)).toEqual(appearance(normal));
    await userEvent.tab();
    focus(create);
    const flag = view.button("Toggle review required");
    expect(appearance(flag)).toEqual(appearance(normal));
    focus(flag);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => flag.getAttribute("aria-pressed")).toBe("true");
    expect(appearance(flag)).toEqual(appearance(primary));
    const hint = view.button("Hint");
    focus(hint);
    const icons = hint.querySelectorAll("svg");
    expect(icons).toHaveLength(2);
    for (const icon of icons)
      expect.soft(getComputedStyle(icon).color).toBe(token("primary"));
    await userEvent.keyboard("{Enter}");
    expect.soft(getComputedStyle(icons[1]).color).toBe(token("accent-error"));
    const dock = view.getByRole("group", { name: "Review actions" });
    focus(show);
    await userEvent.keyboard("{Enter}");
    focus(view.button("Confident"));
    const tab = view.getByRole("tab", { selected: true });
    expect.soft(getComputedStyle(tab).borderBottomColor).toBe(token("primary"));
    const grades = dock.querySelectorAll("button");
    expect(grades).toHaveLength(6);
    for (const [index, grade] of grades.entries()) {
      expect
        .soft(appearance(grade))
        .toEqual(appearance(index < 3 ? normal : primary));
    }
    for (const name of ["Front", "Back", "Explanation"]) {
      const heading = view.getByRole("heading", { name });
      expect.soft(getComputedStyle(heading).color).toBe(token("neutral"));
    }
    const audioError = await view.findByRole("alert");
    expect.soft(getComputedStyle(audioError).color).toBe(token("accent-error"));
  },
);

test.each(["light", "dark"])(
  "inline card links keep Elmethis's %s accent and wrap with text",
  async (scheme) => {
    using view = review(Response.json(fixture));
    view.container.style.colorScheme = scheme;
    const link = await view.findByRole("link", { name: "Details" });
    const style = getComputedStyle(link);
    expect(style.display).toBe("inline");
    view.container.style.color = "var(--elmethis-color-accent-link)";
    expect(style.color).toBe(getComputedStyle(view.container).color);
  },
);

test.each(["New", "Toggle review required"])(
  "Enter after a pointer click on %s reveals instead of writing again",
  async (name) => {
    await page.viewport(400, 640);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const flag = name !== "New";
    using view = review(
      Response.json(blocks("Question\n".repeat(50))),
      Response.json(flag ? { ...first, is_review_required: true } : card(3)),
      Response.json(first),
    );
    await view.findByRole("button", { name: "Show answer" });
    const button = view.button(name);
    await userEvent.click(button);
    if (flag)
      await expect.poll(() => button.getAttribute("aria-pressed")).toBe("true");
    else await view.findByText(/Card created/);
    window.scrollTo(0, document.documentElement.scrollHeight);
    expect(isCenterVisible(button)).toBe(false);
    await userEvent.keyboard("{Enter}");
    expect(view.requests).toHaveLength(3);
    expect(view.getByText("Answer text")).toBeTruthy();
  },
);

test("single-letter grades only apply while the reviewer has focus", async () => {
  using view = pair(
    Response.json(blocks()),
    Response.json(blocks("Next")),
    graded(),
  );
  const outside = document.createElement("h1");
  outside.textContent = "Abyss";
  view.container.prepend(outside);
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}");
  await userEvent.click(outside);
  await userEvent.keyboard("s");
  expect(view.requests).toHaveLength(3);
  view.getByRole("group", { name: "Answer" }).focus();
  await userEvent.keyboard("s");
  await view.findByText("Next");
  expect(await view.requests[3].json()).toEqual({ rating: 4 });
});

test.each(["Refresh card", "Toggle review required", "New"])(
  "keyboard %s on the second card keeps focus and feedback visible",
  async (name) => {
    await page.viewport(390, 740);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const long = "Long question.\n".repeat(60);
    using view = pair(
      Response.json(blocks()),
      Response.json(blocks(`Second\n${long}`)),
      graded(),
      name === "Refresh card"
        ? Response.json(blocks(`Refreshed\n${long}`))
        : name === "New"
          ? Response.json(card(3), { status: 201 })
          : Response.json({ ...second, is_review_required: true }),
    );
    await view.findByText("Question");
    await userEvent.keyboard("{Enter}s");
    await view.findByText(/Second/);
    const button = view.button(name);
    button.focus();
    await userEvent.keyboard("{Enter}");
    if (name === "Refresh card") await view.findByText(/Refreshed/);
    else if (name === "New") {
      const link = await view.findByRole("link", {
        name: "Open new card in Notion",
      });
      expect(open).toHaveBeenCalledOnce();
      expect(isCenterVisible(link)).toBe(true);
    } else
      await expect.poll(() => button.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement === button).toBe(true);
    expect(isCenterVisible(button)).toBe(true);
  },
);

test("grading letters remain active when Tab moves focus onto a grade", async () => {
  using view = pair(
    Response.json(blocks()),
    Response.json(blocks("Second")),
    graded(),
  );
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}{Tab}{Tab}{Tab}{Tab}{Tab}");
  expect(document.activeElement === view.button("Correct")).toBe(true);
  await userEvent.keyboard("s");
  await view.findByText("Second");
  expect(view.requests).toHaveLength(4);
  expect(await view.requests[3].json()).toEqual({ rating: 4 });
});

test("a failed grade focuses its warning after dismissing a zoomed image", async () => {
  await page.viewport(390, 740);
  const sample = blocks("Question", "Long answer.\n".repeat(80));
  const { elements } = sample.back;
  elements.root.children = ["line", "image"];
  elements.image = {
    type: "BlockImage",
    props: { src: "/tests/anki.svg", alt: "Diagram", width: 64, height: 64 },
  };
  const saved = Promise.withResolvers<Response>();
  using view = review(Response.json(sample), saved.promise);
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}s{Tab}{Enter}");
  const dialog = await view.findByRole<HTMLDialogElement>("dialog");
  saved.resolve(new Response(null, { status: 500 }));
  const warning = await view.findByText(/Could not confirm the grade/);
  expect(dialog.open).toBe(true);
  expect(warning.getBoundingClientRect().bottom).toBeLessThan(0);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => document.activeElement === warning).toBe(true);
  expect(isCenterVisible(warning)).toBe(true);
  await userEvent.keyboard("{Enter}");
  expect(dialog.open).toBe(false);
  expect(view.requests).toHaveLength(3);
});

test("a pending grade on a subsequent card does not scroll the answer away", async () => {
  await page.viewport(390, 740);
  const saved = Promise.withResolvers<Response>();
  using view = pair(
    Response.json(blocks()),
    Response.json(blocks("Second\n".repeat(50), "Answer\n".repeat(55))),
    graded(),
    saved.promise,
  );
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}s");
  await view.findByText(/Second/);
  await userEvent.keyboard("{Enter}");
  const answer = view.getByRole("group", { name: "Answer" });
  const y = window.scrollY;
  await userEvent.keyboard("d");
  expect(view.requests).toHaveLength(5);
  expect(window.scrollY).toBe(y);
  expect(document.activeElement === answer).toBe(true);
  saved.resolve(Response.json({ ...second, is_due: false }));
  await view.findByText("Review complete.");
});

test.each(["Refresh card", "Refresh Anki queue"])(
  "a failed pointer refresh keeps %s focused for retry",
  async (name) => {
    const failed = Promise.withResolvers<Response>();
    using view = review(Response.json(blocks()), failed.promise);
    await view.findByText("Question");
    const button = view.button(name);
    await userEvent.click(button);
    await expect.poll(() => view.requests.length).toBe(3);
    failed.resolve(new Response(null, { status: 500 }));
    await view.findByRole("alert");
    expect(document.activeElement === button).toBe(true);
  },
);

test.each(["Refresh card", "Refresh Anki queue"])(
  "pointer activation of %s leaves Enter available for reveal, while keyboard activation retains focus",
  async (name) => {
    await page.viewport(375, 640);
    const load = (text: string) => [
      ...(name === "Refresh Anki queue" ? [queue([first])] : []),
      Response.json(blocks(`${text}\n${"Long question.\n".repeat(60)}`)),
    ];
    using view = review(
      Response.json(blocks()),
      ...load("Refreshed"),
      ...load("Keyboard"),
    );
    await view.findByText("Question");
    const button = view.button(name);
    await userEvent.click(button);
    await view.findByText(/Refreshed/);
    const before = view.requests.length;
    await userEvent.keyboard("{Enter}");
    expect(view.requests).toHaveLength(before);
    expect(view.getByText("Answer text")).toBeTruthy();
    button.focus();
    await userEvent.keyboard("{Enter}");
    await view.findByText(/Keyboard/);
    expect(document.activeElement === button).toBe(true);
    expect(isCenterVisible(button)).toBe(true);
  },
);

test("keyboard activation inside card disclosures and tabs never reveals or grades the card", async () => {
  using view = review(Response.json(fixture));
  const hint = await view.findByRole("button", { name: "Hint" });
  hint.focus();
  await userEvent.keyboard("{Enter}");
  expect(hint.getAttribute("aria-expanded")).toBe("true");
  expect(view.queryByRole("region", { name: "Back" })).toBeNull();
  view.button("Show answer").focus();
  await userEvent.keyboard("{Enter}");
  view.button("Show roots").focus();
  await userEvent.keyboard(" ");
  expect(isCenterVisibleAfterScroll(view.getByText("x = 2"))).toBe(true);
  view.getByRole("tab", { name: "Question" }).focus();
  await userEvent.keyboard("{ArrowRight}s");
  expect(view.getByRole("tab", { name: "Answer", selected: true })).toBe(
    document.activeElement,
  );
  expect(isCenterVisibleAfterScroll(view.getByText("Both are positive."))).toBe(
    true,
  );
  expect(view.requests).toHaveLength(2);

  function isCenterVisibleAfterScroll(element: HTMLElement) {
    element.scrollIntoView({ block: "center" });
    return isCenterVisible(element);
  }
});

test.each(["renamed", "added"])(
  "refresh identifies a focused disclosure by its rich label when another label is %s",
  async (change) => {
    const response = Promise.withResolvers<Response>();
    using view = review(Response.json(fixture), response.promise);
    const hint = await view.findByRole("button", { name: "Hint" });
    await userEvent.click(view.button("Refresh card"));
    hint.focus();
    const updated = structuredClone(fixture);
    if (change === "renamed") updated.front.elements[":9"].props.text = "Other";
    else {
      const { front } = updated;
      Object.assign(front.elements, {
        extra: { type: "Toggle", props: { summary: "Extra" } },
      });
      front.elements.root.children.unshift("extra");
    }
    response.resolve(Response.json(updated));
    await expect.poll(() => hint.isConnected).toBe(false);
    const expected =
      change === "added"
        ? view.button("Hint")
        : view.getByText("Queue: 1").parentElement!;
    expect(document.activeElement === expected).toBe(true);
  },
);

test.each(["unchanged", "removed"])(
  "refresh keeps a focused card link or restores a safe target if %s",
  async (change) => {
    await page.viewport(460, 680);
    const response = Promise.withResolvers<Response>();
    using view = review(Response.json(fixture), response.promise);
    const original = await view.findByRole("link", { name: "Details" });
    await userEvent.click(view.button("Refresh card"));
    await userEvent.tab();
    expect(document.activeElement === original).toBe(true);
    response.resolve(
      Response.json(change === "unchanged" ? fixture : blocks("Changed")),
    );
    await expect.poll(() => original.isConnected).toBe(false);
    const expected =
      change === "unchanged"
        ? view.getByRole("link", { name: "Details" })
        : view.getByText("Queue: 1").parentElement!;
    expect(document.activeElement === expected).toBe(true);
    expect(isCenterVisible(expected)).toBe(true);
  },
);

test.each([
  [390, 700, 16],
  [844, 300, 16],
  [1024, 768, 16],
  [568, 320, 24],
])(
  "the future warning and the start of a long question stay visible at %i × %i with %ipx text",
  async (width, height, size) => {
    await page.viewport(width, height);
    const root = document.documentElement;
    const previous = root.style.fontSize;
    using restore = {
      [Symbol.dispose]() {
        root.style.fontSize = previous;
      },
    };
    root.style.fontSize = `${size}px`;
    const long = "Long question.\n".repeat(55);
    const last = Promise.withResolvers<Response>();
    using view = renderAnki(
      queue([card(1, false)], "next"),
      Response.json(blocks(long)),
      last.promise,
      Response.json(blocks("Next\n" + long)),
      graded(),
    );
    view.container.className = "home home-content";
    view.container.style.paddingTop = "10rem";
    function check() {
      const warning = view.getByText("Not due yet");
      const heading = view.getByRole("heading", { name: "Front" });
      expect(
        isCenterVisible(warning),
        JSON.stringify(warning.getBoundingClientRect()),
      ).toBe(true);
      expect(isCenterVisible(heading)).toBe(true);
    }
    await view.findByRole("button", { name: "Show answer" });
    check();
    last.resolve(queue([card(2, false)]));
    await view.findByText("Queue: 2");
    check();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(view.button("Correct"));
    await view.findByText(/Next/);
    check();
  },
);

test("a replacement card does not inherit the preview answer's Space scroll", async () => {
  await page.viewport(390, 700);
  const last = Promise.withResolvers<Response>();
  const long = "Long line.\n".repeat(80);
  using view = renderReview(
    queue([first, card(2, false)], "next"),
    Response.json(blocks("Preview", long)),
    last.promise,
    Response.json(blocks(`Final\n${long}`)),
    Response.json(blocks("Rescheduled")),
  );
  await view.findByText("Preview");
  await userEvent.keyboard("{Enter}");
  await new Promise(requestAnimationFrame);
  const initial = window.scrollY;
  function scrolling() {
    if (window.scrollY <= initial) return;
    window.removeEventListener("scroll", scrolling);
    last.resolve(queue([{ ...first, updated_at: "2026-01-02T00:00:00Z" }]));
  }
  window.addEventListener("scroll", scrolling);
  try {
    await userEvent.keyboard(" ");
    await view.findByText(/Final/);
    await settleScroll();
  } finally {
    window.removeEventListener("scroll", scrolling);
  }
  expect(isCenterVisible(view.getByText("Not due yet"))).toBe(true);
  expect(isCenterVisible(view.getByRole("heading", { name: "Front" }))).toBe(
    true,
  );
});

test("short viewports start on the question, even when the next card loads slowly", async () => {
  await page.viewport(844, 300);
  const next = Promise.withResolvers<Response>();
  using view = pair(Response.json(blocks()), next.promise, graded());
  const first = await view.findByText("Question");
  expect(isCenterVisible(first)).toBe(true);
  await userEvent.keyboard("{Enter}s");
  await view.findByText("Loading card…");
  next.resolve(Response.json(blocks("Second")));
  expect(isCenterVisible(await view.findByText("Second"))).toBe(true);
});

test.each(["mouse", "touch"])(
  "a double activation of Show answer cannot also grade (%s)",
  async (pointer) => {
    await page.viewport(375, 667);
    using view = review(
      Response.json(blocks()),
      graded(),
      Response.json(blocks("Second")),
    );
    const show = await view.findByRole("button", { name: "Show answer" });
    if (pointer === "mouse") await userEvent.dblClick(show);
    else {
      const { left, top, width, height } = show.getBoundingClientRect();
      await tap(show);
      const target = document
        .elementFromPoint(left + width / 2, top + height / 2)!
        .closest("button")!;
      await tap(target);
    }
    expect(view.requests).toHaveLength(2);
    expect(view.button("Correct")).toBeTruthy();
  },
);

test.each(["mouse", "touch"])(
  "a second %s press on Correct cannot reveal the next answer",
  async (pointer) => {
    await page.viewport(375, 667);
    using view = pair(
      Response.json(blocks()),
      Response.json(blocks("Second", "Hidden answer")),
      graded(),
    );
    await view.findByText("Question");
    await userEvent.keyboard("{Enter}");
    const press =
      pointer === "touch"
        ? tap
        : (button: HTMLElement) => userEvent.click(button);
    await press(view.button("Correct"));
    await view.findByText("Second");
    // The replacement button is at the same point, but a new DOM target
    // can reset the browser's click count to one.
    await press(view.button("Show answer"));
    expect(view.queryByText("Hidden answer")).toBeNull();
    expect(view.requests).toHaveLength(4);
    await userEvent.keyboard("{Enter}");
    expect(view.getByText("Hidden answer")).toBeTruthy();
  },
);

test.each([
  [320, 568],
  [844, 300],
  [1024, 768],
])(
  "the answer and grade controls fit at %i × %i and the next card starts above the dock",
  async (width, height) => {
    await page.viewport(width, height);
    const long = "Long content.\n".repeat(45);
    using view = pair(
      Response.json(blocks(long, `Solution\n${long}`)),
      Response.json(blocks("Second")),
      graded(),
    );
    await view.findByRole("button", { name: "Show answer" });
    await userEvent.keyboard("{Enter}");
    const answer = view.getByRole("group", { name: "Answer" });
    expect(document.activeElement).toBe(answer);
    expect(isCenterVisible(view.getByRole("heading", { name: "Back" }))).toBe(
      true,
    );
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    const dock = view.getByRole("group", { name: "Review actions" });
    for (const button of dock.querySelectorAll("button")) {
      expect(isCenterVisible(button)).toBe(true);
      expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    expect(
      view.getByText("Reason").getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(dock.getBoundingClientRect().top);
    await userEvent.keyboard("s");
    const front = await view.findByText("Second");
    expect(isCenterVisible(front)).toBe(true);
    expect(document.activeElement?.textContent).toContain("Card 2");
    expect(view.queryByRole("region", { name: "Back" })).toBeNull();
    expect(await view.requests[3].json()).toEqual({ rating: 4 });
  },
);

test("native Enter and Space activate focused controls, and a failed grade is visible even on a long card", async () => {
  await page.viewport(375, 640);
  using view = review(
    Response.json(blocks("Question", "Long answer\n".repeat(50))),
    Response.json({ ...first, is_review_required: true }),
    new Response(null, { status: 500 }),
  );
  const show = await view.findByRole("button", { name: "Show answer" });
  const flag = view.button("Toggle review required");
  flag.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => flag.getAttribute("aria-pressed")).toBe("true");
  expect(view.queryByRole("region", { name: "Back" })).toBeNull();
  show.focus();
  await userEvent.keyboard(" ");
  await userEvent.keyboard("{Tab}");
  expect(document.activeElement).toBe(view.button("Forgetful"));
  await userEvent.keyboard("{Enter}");
  const alert = await view.findByRole("alert");
  expect(document.activeElement).toBe(alert);
  expect(isCenterVisible(alert)).toBe(true);
  expect(await view.requests[3].json()).toEqual({ rating: 0 });
  await userEvent.keyboard("s");
  expect(view.requests).toHaveLength(4);
});

test.each(["mouse", "touch"])(
  "a delayed grade cannot activate the next card under a held %s",
  async (pointer) => {
    await page.viewport(390, 700);
    const saved = Promise.withResolvers<Response>();
    using view = pair(
      Response.json(blocks()),
      Response.json(blocks("Next question")),
      saved.promise,
    );
    const show = await view.findByRole("button", { name: "Show answer" });
    await userEvent.click(show);
    await userEvent.click(view.button("Incorrect"));
    const pending = view.button("Incorrect");
    expect(pending.getAttribute("aria-disabled")).toBe("true");
    const press = pointer === "touch" ? tap : clickThroughUpdate;
    await press(pending, async () => {
      saved.resolve(graded());
      await expect.poll(() => view.requests.length).toBe(4);
      expect(view.queryByText("Next question")).toBeNull();
      expect(pending.getAttribute("aria-disabled")).toBe("true");
    });
    await view.findByText("Next question");
    expect(view.button("Show answer")).toBeTruthy();
    expect(view.requests).toHaveLength(4);
  },
);

test.each(["mouse", "touch"])(
  "a double activation of New creates one page (%s)",
  async (pointer) => {
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    using view = review(
      Response.json(blocks()),
      Response.json(card(3), { status: 201 }),
    );
    await view.findByText("Question");
    const create = view.button("New");
    if (pointer === "mouse") await userEvent.dblClick(create);
    else {
      await tap(create);
      await view.findByText(/Card created/);
      await tap(create);
    }
    expect(open).toHaveBeenCalledOnce();
    expect(view.requests).toHaveLength(3);
  },
);

test.each(["Enter", "Space"] as const)(
  "holding %s across creation cannot submit twice",
  async (key) => {
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const created = Promise.withResolvers<Response>();
    using view = review(Response.json(blocks()), created.promise);
    await view.findByText("Question");
    const create = view.button("New");
    create.focus();
    await userEvent.keyboard("{Enter}");
    expect(create.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement === create).toBe(true);
    await holdActivationKey(key, async () => {
      created.resolve(Response.json(card(3), { status: 201 }));
      await view.findByText(/Card created/);
    });
    expect(open).toHaveBeenCalledOnce();
    expect(view.requests).toHaveLength(3);
  },
);

test.each(["success", "failure"])(
  "a delayed grade %s leaves keyboard focus on navigation",
  async (outcome) => {
    await page.viewport(844, 320);
    const saved = Promise.withResolvers<Response>();
    using view = pair(
      Response.json(blocks()),
      Response.json(blocks("Second")),
      saved.promise,
    );
    const nav = document.createElement("a");
    nav.href = "/";
    nav.textContent = "Bookmarks";
    view.container.prepend(nav);
    await view.findByText("Question");
    await userEvent.keyboard("{Enter}s");
    nav.focus();
    expect(isCenterVisible(nav)).toBe(true);
    if (outcome === "success") {
      saved.resolve(graded());
      await view.findByText("Second");
    } else {
      saved.resolve(new Response(null, { status: 500 }));
      await view.findByRole("alert");
    }
    expect(document.activeElement === nav).toBe(true);
    expect(isCenterVisible(nav)).toBe(true);
  },
);

test("replacing a card never changes the destination of an editor link during a tap", async () => {
  await page.viewport(390, 740);
  const refresh = Promise.withResolvers<Response>();
  using view = review(
    Response.json(blocks()),
    refresh.promise,
    Response.json(blocks("Changed")),
  );
  await view.findByText("Question");
  const editor = view.getByRole<HTMLAnchorElement>("link", {
    name: "Edit in Notion",
  });
  const opened: string[] = [];
  view.container.addEventListener("click", (event) => {
    event.preventDefault();
    const link = event.target instanceof Element && event.target.closest("a");
    if (link) opened.push(link.href);
  });
  await userEvent.click(view.button("Refresh Anki queue"));
  await tap(editor, async () => {
    refresh.resolve(queue([second]));
    await expect.poll(() => view.requests.length).toBe(4);
  });
  await view.findByText("Changed");
  expect(opened).toEqual([first.url]);
  expect(
    view.getByRole<HTMLAnchorElement>("link", { name: "Edit in Notion" }).href,
  ).toBe(second.url);
});
