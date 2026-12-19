import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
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
  const view = renderAnki(queue([first, second]), ...responses);
  view.container.className = "home home-content";
  view.container.style.paddingTop = "10rem";
  return view;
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

test("a repeated tap on Close cannot grade the card underneath the image dialog", async () => {
  await page.viewport(390, 740);
  const sample = blocks();
  sample.back.elements.line = {
    type: "BlockImage",
    props: { src: "/tests/anki.svg", alt: "Diagram" },
  };
  using view = review(
    Response.json(sample),
    graded(),
    Response.json(blocks("Second")),
  );
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}");
  await tap(view.button("Zoom image: Diagram"));
  const dialog = view.getByRole<HTMLDialogElement>("dialog");
  const image = dialog.querySelector("img")!;
  // Simulate a portrait image without downloading a second fixture.
  image.style.aspectRatio = "1 / 2";
  await image.decode();
  const grade = view.button("Confident");
  const next = await repeatTap(view.button("Close"), async () => {
    expect(dialog.open).toBe(false);
  });
  expect(grade.contains(next)).toBe(true);
  expect(view.requests).toHaveLength(2);
});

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
  using view = review(
    Response.json(blocks()),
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
  "Anki actions have at least 4.5:1 text and 3:1 focus contrast in %s mode",
  async (scheme) => {
    using view = review(Response.json(fixture));
    view.container.style.colorScheme = scheme;
    const show = await view.findByRole("button", { name: "Show answer" });
    const canvas = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!;
    function contrast(button: HTMLElement, surface?: HTMLElement) {
      const style = getComputedStyle(button);
      function luminance(color: string) {
        // Paint over the previous pixel to include translucent text colors.
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b] = Array.from(
          canvas.getImageData(0, 0, 1, 1).data,
          (byte) => {
            const value = byte / 255;
            return value <= 0.04045
              ? value / 12.92
              : ((value + 0.055) / 1.055) ** 2.4;
          },
        );
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      const bg = luminance(
        surface
          ? getComputedStyle(surface).backgroundColor
          : style.backgroundColor,
      );
      const fg = luminance(surface ? style.outlineColor : style.color);
      return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
    }
    const ratios = [contrast(view.button("New")), contrast(show)];
    const indicators: number[] = [];
    function focus(button: HTMLElement, surface: HTMLElement) {
      button.focus();
      expect(button.matches(":focus-visible")).toBe(true);
      expect(getComputedStyle(button).outlineStyle).not.toBe("none");
      indicators.push(contrast(button, surface));
    }
    await userEvent.tab();
    focus(view.button("New"), view.container);
    focus(view.button("Hint"), view.getByRole("region", { name: "Front" }));
    const dock = view.getByRole("group", { name: "Review actions" });
    focus(show, dock);
    await userEvent.keyboard("{Enter}");
    focus(view.button("Confident"), dock);
    ratios.push(
      ...Array.from(dock.querySelectorAll("button"), (button) =>
        contrast(button),
      ),
    );
    expect(
      Math.min(...indicators),
      JSON.stringify(indicators),
    ).toBeGreaterThanOrEqual(3);
    expect(ratios).toHaveLength(8);
    expect(Math.min(...ratios), JSON.stringify(ratios)).toBeGreaterThanOrEqual(
      4.5,
    );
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
  using view = review(
    Response.json(blocks()),
    graded(),
    Response.json(blocks("Next")),
  );
  const outside = document.createElement("h1");
  outside.textContent = "Abyss";
  view.container.prepend(outside);
  await view.findByText("Question");
  await userEvent.keyboard("{Enter}");
  await userEvent.click(outside);
  await userEvent.keyboard("s");
  expect(view.requests).toHaveLength(2);
  view.getByRole("group", { name: "Answer" }).focus();
  await userEvent.keyboard("s");
  await view.findByText("Next");
  expect(await view.requests[2].json()).toEqual({ rating: 4 });
});

test.each(["Refresh card", "Refresh Anki queue"])(
  "pointer activation of %s leaves Enter available for reveal, while keyboard activation retains focus",
  async (name) => {
    await page.viewport(375, 640);
    const load = (text: string) => [
      ...(name === "Refresh Anki queue" ? [queue([first, second])] : []),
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
        : view.getByText("Queue: 2").parentElement!;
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
        : view.getByText("Queue: 2").parentElement!;
    expect(document.activeElement === expected).toBe(true);
    expect(isCenterVisible(expected)).toBe(true);
  },
);

test.each([
  [390, 700],
  [844, 300],
  [1024, 768],
])(
  "the future warning and the start of a long question stay visible at %i × %i",
  async (width, height) => {
    await page.viewport(width, height);
    const long = "Long question.\n".repeat(55);
    using view = renderAnki(
      queue([card(1, false), card(2, false)]),
      Response.json(blocks(long)),
      graded(),
      Response.json(blocks("Next\n" + long)),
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
    await userEvent.keyboard("{Enter}");
    await userEvent.click(view.button("Correct"));
    await view.findByText(/Next/);
    check();
  },
);

test("short viewports start on the question, even when the next card loads slowly", async () => {
  await page.viewport(844, 300);
  const next = Promise.withResolvers<Response>();
  using view = review(Response.json(blocks()), graded(), next.promise);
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
    using view = review(
      Response.json(blocks()),
      graded(),
      Response.json(blocks("Second", "Hidden answer")),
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
    using view = review(
      Response.json(blocks(long, `Solution\n${long}`)),
      graded(),
      Response.json(blocks("Second")),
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
    expect(await view.requests[2].json()).toEqual({ rating: 4 });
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
    using view = review(
      Response.json(blocks()),
      saved.promise,
      Response.json(blocks("Next question")),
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
    using view = review(
      Response.json(blocks()),
      saved.promise,
      Response.json(blocks("Second")),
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
