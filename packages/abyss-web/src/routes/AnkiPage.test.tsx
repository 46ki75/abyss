import { fireEvent, waitFor } from "@solidjs/testing-library";
import { onlineManager } from "@tanstack/solid-query";
import { flush } from "solid-js";
import { expect, test, vi } from "vitest";
import { blocks, card } from "../../tests/anki";
import { queue, renderAnki } from "../../tests/anki-page";

const first = card(1);
const second = card(2, false);
const error = () =>
  Response.json({ error: "private failure" }, { status: 500 });
const key = (key: string) =>
  flush(() => fireEvent.keyDown(document.body, { key }));

test("paginates in server order, including future cards, and submits one rating before advancing", async () => {
  const pending = Promise.withResolvers<Response>();
  using view = renderAnki(
    queue([first], "next +/="),
    queue([first, second]),
    Response.json(blocks()),
    pending.promise,
    Response.json(blocks("Second", "Other answer")),
    Response.json(second),
  );
  expect(view.getByRole("status").textContent).toContain("Loading Anki");
  await view.findByText("Question");
  expect(view.getByText("Due: 1")).toBeTruthy();
  expect(view.getByText("Queue: 2")).toBeTruthy();
  expect(view.container.textContent).not.toContain(first.title);
  expect(
    view.getByRole("link", { name: "Edit in Notion" }).getAttribute("href"),
  ).toBe(first.url);
  expect(view.requests.map((r) => new URL(r.url).pathname)).toEqual([
    "/api/rust/anki",
    "/api/rust/anki",
    `/api/rust/anki/${first.page_id}/blocks`,
  ]);
  expect(new URL(view.requests[1].url).searchParams.get("next_cursor")).toBe(
    "next +/=",
  );
  key("Enter");
  key("s");
  expect(view.button("Correct").getAttribute("aria-disabled")).toBe("true");
  key("d");
  view.button("Correct").click();
  view.button("New").click();
  view.button("Refresh Anki queue").click();
  await waitFor(() => expect(view.requests).toHaveLength(4));
  expect(view.getByText("Answer text")).toBeTruthy();
  const review = view.requests[3];
  expect(review.method).toBe("POST");
  expect(new URL(review.url).pathname).toBe(
    `/api/rust/anki/${first.page_id}/reviews`,
  );
  expect(await review.json()).toEqual({ rating: 4 });
  pending.resolve(Response.json({ ...first, is_due: false }));
  await view.findByText("Second");
  expect(view.getByText("Due: 0")).toBeTruthy();
  expect(view.getByText("Not due yet")).toBeTruthy();
  expect(view.queryByText("Answer text")).toBeNull();
  expect(view.queryByText("Other answer")).toBeNull();
  key(" ");
  key("q");
  await view.findByText("Review complete.");
  expect(await view.requests[5].json()).toEqual({ rating: 0 });
  expect(
    view.requests.every(
      (request) => request.cache === "no-store" && request.redirect === "error",
    ),
  ).toBe(true);
  expect(view.queryByRole("group", { name: "Review actions" })).toBeNull();
});

test("a rescheduled card repeated on a later page takes its latest position and due status", async () => {
  const due = card(2);
  const moved = {
    ...first,
    is_due: false,
    next_review_at: "2030-01-01T00:00:00Z",
  };
  using view = renderAnki(
    queue([first, due], "cursor"),
    queue([card(3), moved]),
    Response.json(blocks()),
  );
  await view.findByText("Question");
  expect(view.getByText("Due: 2")).toBeTruthy();
  expect(view.getByText("Queue: 3")).toBeTruthy();
  expect(new URL(view.requests[2].url).pathname).toBe(
    `/api/rust/anki/${due.page_id}/blocks`,
  );
  expect(view.queryByText("Not due yet")).toBeNull();
});

test("flag updates use the saved state without hiding the answer; refreshing content hides it", async () => {
  using view = renderAnki(
    queue([first]),
    Response.json(blocks()),
    Response.json({ ...first, is_review_required: true }),
    Response.json(first),
    Response.json(blocks("Edited")),
  );
  await view.findByText("Question");
  key("Enter");
  const flag = view.button("Toggle review required");
  expect(flag.getAttribute("aria-pressed")).toBe("false");
  flag.click();
  await waitFor(() => expect(flag.getAttribute("aria-pressed")).toBe("true"));
  expect(view.getByText("Answer text")).toBeTruthy();
  flag.click();
  await waitFor(() => expect(flag.getAttribute("aria-pressed")).toBe("false"));
  for (const [index, value] of [true, false].entries()) {
    const request = view.requests[index + 2];
    expect(request.method).toBe("PATCH");
    expect(new URL(request.url).pathname).toBe(
      `/api/rust/anki/${first.page_id}`,
    );
    expect(await request.json()).toEqual({ is_review_required: value });
  }
  view.button("Refresh card").click();
  await view.findByText("Edited");
  expect(view.queryByText("Answer text")).toBeNull();
  expect(view.requests).toHaveLength(5);
});

test("creates once even from an empty collection, retaining a safe editor link if the popup is blocked", async () => {
  using open = vi.spyOn(window, "open").mockReturnValue(null);
  using view = renderAnki(
    queue([]),
    Response.json(first, { status: 201 }),
    queue([first]),
    Response.json(blocks()),
  );
  await view.findByText("No Anki cards yet.");
  const create = view.button("New");
  flush(() => {
    create.click();
    create.click();
  });
  expect(
    (
      await view.findByRole("link", { name: "Open new card in Notion" })
    ).getAttribute("href"),
  ).toBe(first.url);
  expect(open).toHaveBeenCalledWith(first.url, "_blank", "noopener,noreferrer");
  expect(view.requests).toHaveLength(2);
  expect(view.requests[1].method).toBe("POST");
  expect(await view.requests[1].json()).toEqual({});
  view.button("Refresh Anki queue").click();
  await view.findByText("Question");
});

test("another creation retires the previous editor link, even if the new result is uncertain", async () => {
  using open = vi.spyOn(window, "open").mockReturnValue(null);
  const pending = Promise.withResolvers<Response>();
  using view = renderAnki(
    queue([]),
    Response.json(first, { status: 201 }),
    pending.promise,
  );
  await view.findByText("No Anki cards yet.");
  view.button("New").click();
  await view.findByText(/Card created/);
  flush(() => view.button("New").click());
  expect(view.queryByText(/Card created/)).toBeNull();
  pending.resolve(error());
  await view.findByText(/Could not confirm card creation/);
  expect(view.queryByRole("link")).toBeNull();
  expect(open).toHaveBeenCalledOnce();
});

test("does not open unsafe URLs for existing or newly created cards", async () => {
  using open = vi.spyOn(window, "open").mockReturnValue(null);
  const unsafe = { ...first, url: "javascript:alert(1)" };
  using view = renderAnki(
    queue([unsafe]),
    Response.json(blocks()),
    Response.json(unsafe, { status: 201 }),
  );
  await view.findByText("Question");
  view.button("New").click();
  await view.findByText(/Card created/);
  expect(view.queryByRole("link")).toBeNull();
  expect(open).not.toHaveBeenCalled();
});

test.each(["grade", "create", "flag"])(
  "never replays an uncertain %s, even offline or after a failed queue refresh",
  async (operation) => {
    onlineManager.setOnline(false);
    try {
      using view = renderAnki(
        queue([first]),
        Response.json(blocks()),
        error(),
        error(),
        queue([second]),
        Response.json(blocks("Recovered")),
      );
      await view.findByText("Question");
      key("Enter");
      if (operation === "grade") key("a");
      else
        view
          .button(operation === "flag" ? "Toggle review required" : "New")
          .click();
      await view.findByText(/Check Notion/);
      expect(view.getByText("Answer text")).toBeTruthy();
      expect(view.container.textContent).not.toContain("private failure");
      onlineManager.setOnline(true);
      view.button("Refresh Anki queue").click();
      await view.findByText(/Could not load the Anki queue/);
      key("a");
      view.button("New").click();
      view.button("Toggle review required").click();
      expect(view.requests).toHaveLength(4);
      view.button("Refresh Anki queue").click();
      await view.findByText("Recovered");
      expect(view.queryByRole("alert")).toBeNull();
      expect(view.requests).toHaveLength(6);
    } finally {
      onlineManager.setOnline(true);
    }
  },
);

test("a response for a different card cannot advance the queue", async () => {
  using view = renderAnki(
    queue([first, second]),
    Response.json(blocks()),
    Response.json(second),
  );
  await view.findByText("Question");
  key("Enter");
  key("d");
  await view.findByText(/Could not confirm the grade/);
  expect(view.getByText("Answer text")).toBeTruthy();
  expect(view.requests).toHaveLength(3);
});

test.each(["queue", "blocks", "create"])(
  "unmount cancels a pending %s and suppresses late editor navigation",
  async (phase) => {
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const pending = Promise.withResolvers<Response>();
    const initial = phase === "queue" ? [] : [queue([first])];
    if (phase === "create") initial.push(Response.json(blocks()));
    using view = renderAnki(...initial, pending.promise);
    if (phase === "create") {
      await view.findByText("Question");
      view.button("New").click();
    }
    await waitFor(() => expect(view.requests).toHaveLength(initial.length + 1));
    const request = view.requests.at(-1)!;
    view.unmount();
    expect(request.signal.aborted).toBe(true);
    pending.resolve(Response.json(second));
    // Drain the fulfilled response's promise chain before a negative assertion.
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(open).not.toHaveBeenCalled();
  },
);

test.each(["HTML", "JSON"])(
  "a generic %s gateway error does not diagnose a queue limit",
  async (format) => {
    const failure =
      format === "HTML"
        ? new Response("<p>Bad Gateway</p>", {
            status: 502,
            headers: { "content-type": "text/html" },
          })
        : Response.json({ error: "Bad Gateway" }, { status: 502 });
    using view = renderAnki(queue([first], "next"), failure);
    const alert = await view.findByRole("alert");
    expect(alert.textContent).toBe(
      "Could not load the Anki queue. Refresh to try again.",
    );
    expect(view.queryByRole("link")).toBeNull();
    expect(view.requests).toHaveLength(2);
  },
);

test.each([
  [500, "Card exceeds the renderer nesting limit", /Reduce.*nesting.*Notion/i],
  [404, "Card not found", /refresh the queue/i],
] as const)(
  "a %i block failure explains recovery without grading a missing answer",
  async (status, message, guidance) => {
    const missing = status === 404;
    using view = renderAnki(
      queue([first, second]),
      Response.json({ error: message }, { status }),
      ...(missing ? [queue([second])] : []),
      Response.json(blocks("Recovered")),
    );
    const alert = await view.findByRole("alert");
    expect(alert.textContent).toMatch(guidance);
    expect(
      view.getByRole("link", { name: "Edit in Notion" }).getAttribute("href"),
    ).toBe(first.url);
    key("Enter");
    key("s");
    expect(view.requests).toHaveLength(2);
    view.button(missing ? "Refresh Anki queue" : "Refresh card").click();
    await view.findByText("Recovered");
    expect(view.queryByRole("alert")).toBeNull();
    expect(view.requests.every((request) => request.method === "GET")).toBe(
      true,
    );
    expect(new URL(view.requests.at(-1)!.url).pathname).toBe(
      `/api/rust/anki/${missing ? second.page_id : first.page_id}/blocks`,
    );
  },
);

test("rejects incomplete or cyclic queues, and recovers from a block failure without submitting blind grades", async () => {
  using view = renderAnki(
    queue([first], "cursor"),
    queue([second], "cursor"),
    queue([first], "next"),
    Response.json({ error: "Incomplete Anki query" }, { status: 502 }),
    queue([first]),
    error(),
    Response.json(blocks()),
  );
  await view.findByText(/Could not load the Anki queue/);
  expect(view.queryByRole("link")).toBeNull();
  view.button("Refresh Anki queue").click();
  await view.findByText(/10,000/);
  view.button("Refresh Anki queue").click();
  await view.findByText(/Could not load this card/);
  key("Enter");
  key("s");
  expect(view.requests).toHaveLength(6);
  view.button("Refresh card").click();
  await view.findByText("Question");
  expect(view.queryByRole("alert")).toBeNull();
});
