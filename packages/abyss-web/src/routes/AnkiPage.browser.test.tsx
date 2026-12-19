import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { blocks, card } from "../../tests/anki";
import { queue, renderAnki } from "../../tests/anki-page";
import { holdActivationKey } from "../../tests/keyboard";
import { clickThroughUpdate, tap } from "../../tests/pointer";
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
    await userEvent.click(create);
    expect(create.getAttribute("aria-disabled")).toBe("true");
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
