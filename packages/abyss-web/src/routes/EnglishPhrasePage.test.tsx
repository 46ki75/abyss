import { fireEvent, waitFor } from "@solidjs/testing-library";
import { onlineManager } from "@tanstack/solid-query";
import { flush } from "solid-js";
import { expect, test, vi } from "vitest";
import { phrase, renderPage } from "../../tests/english-phrase";

const first = {
  ...phrase("a", "Hello!"),
  tts: "https://example.test/hello.mp3",
};
const second = phrase("b", "Goodbye!");

test("loads once and cycles through rich phrases, audio and links without resetting preferences", async () => {
  using play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  using view = renderPage(Response.json([first, second]));
  expect(view.getByRole("status").textContent).toContain(
    "Loading English phrases",
  );
  expect((await view.findByText(first.text)).closest("strong")).not.toBeNull();
  expect(view.container.textContent).not.toContain(first.description);
  const link = () => view.getByRole("link", { name: "Open in Notion" });
  expect(link().getAttribute("href")).toBe(first.url);
  const toggle = view.getByRole<HTMLInputElement>("switch", {
    name: "Autoplay TTS",
  });
  const recorder = view.getByRole("region", { name: "Voice recorder" });
  flush(() => toggle.click());
  expect(play).toHaveBeenCalledOnce();
  flush(() => fireEvent.keyDown(document.body, { key: "ArrowRight" }));
  expect(view.getByText(second.text).closest("strong")).not.toBeNull();
  expect(link().getAttribute("href")).toBe(second.url);
  expect(view.queryByRole("button", { name: "Replay audio" })).toBeNull();
  flush(() => view.getByRole("button", { name: "Next phrase" }).click());
  expect(view.getByText(first.text)).toBeTruthy();
  expect(view.container.querySelector("audio")?.src).toBe(first.tts);
  expect(view.container.querySelector("audio")?.autoplay).toBe(true);
  expect(view.getByRole("region", { name: "Voice recorder" })).toBe(recorder);
  expect(view.requests).toHaveLength(1);
  const [request] = view.requests;
  expect(request.method).toBe("GET");
  expect(new URL(request.url).pathname).toBe("/api/rust/english-phrase");
  expect(request.cache).toBe("no-store");
});

test("recovers from load errors and empty lists, keeps stale data on refresh failure, and ignores unsafe URLs", async () => {
  const error = () =>
    Response.json({ error: "private error" }, { status: 500 });
  using view = renderPage(
    error(),
    Response.json([]),
    Response.json([
      { ...first, url: "javascript:alert(1)", tts: "file:///audio" },
    ]),
    error(),
  );
  const refresh = view.getByRole<HTMLButtonElement>("button", {
    name: "Refresh English phrases",
  });
  expect(refresh.disabled).toBe(true);
  await view.findByRole("alert");
  expect(view.container.textContent).not.toContain("private error");
  expect(view.queryByRole("region", { name: "Voice recorder" })).toBeNull();
  refresh.click();
  await view.findByText("No English phrases yet.");
  expect(view.queryByRole("alert")).toBeNull();
  refresh.click();
  await view.findByText(first.text);
  expect(view.queryByRole("link")).toBeNull();
  expect(view.queryByRole("button", { name: "Replay audio" })).toBeNull();
  expect(view.queryByRole("button", { name: "Next phrase" })).toBeNull();
  refresh.click();
  await view.findByRole("alert");
  expect(view.getByText(first.text)).toBeTruthy();
  expect(view.requests).toHaveLength(4);
});

test("a return visit uses fresh phrases but starts from the new first phrase after expiry", async () => {
  const now = Date.now();
  using clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const fresh = Promise.withResolvers<Response>();
  using view = renderPage(Response.json([first]), fresh.promise);
  await view.findByText(first.text);
  clock.mockReturnValue(now + 29 * 60_000);
  view.revisit();
  await view.findByText(first.text);
  expect(view.requests).toHaveLength(1);
  clock.mockReturnValue(now + 31 * 60_000);
  view.revisit();
  await waitFor(() => expect(view.requests).toHaveLength(2));
  expect(view.queryByText(first.text)).toBeNull();
  expect(view.getByText("Loading English phrases…")).toBeTruthy();
  fresh.resolve(Response.json([second, first]));
  await view.findByText(/of 2/);
  expect(view.getByText("Phrase 1 of 2")).toBeTruthy();
  expect(view.getByText(second.text)).toBeTruthy();
});

test("refresh follows the current page ID and picks the first phrase if it disappears", async () => {
  using view = renderPage(
    Response.json([first, second]),
    Response.json([second, { ...first, tts: null }]),
    Response.json([first, { ...second, tts: first.tts }]),
    Response.json([first]),
  );
  const refresh = view.getByRole("button", { name: "Refresh English phrases" });
  await view.findByText(first.text);
  refresh.click();
  await view.findByText("Phrase 2 of 2");
  expect(view.getByText(first.text)).toBeTruthy();
  expect(view.queryByRole("button", { name: "Replay audio" })).toBeNull();
  view.getByRole("button", { name: "Next phrase" }).click();
  await view.findByText(second.text);
  refresh.click();
  await view.findByRole("button", { name: "Replay audio" });
  expect(view.getByText(second.text)).toBeTruthy();
  refresh.click();
  await view.findByText(first.text);
  expect(view.queryByRole("button", { name: "Next phrase" })).toBeNull();
});

test("autoplay starts a fresh clip when consecutive phrases share one audio URL", async () => {
  using play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  using view = renderPage(
    Response.json([first, { ...second, tts: first.tts }]),
  );
  const next = await view.findByRole("button", { name: "Next phrase" });
  flush(() => view.getByRole("switch").click());
  const original = view.container.querySelector("audio");
  expect(play.mock.contexts).toEqual([original]);
  flush(() => next.click());
  const current = view.container.querySelector("audio");
  expect(current).not.toBe(original);
  expect(current?.src).toBe(first.tts);
  expect(current?.autoplay).toBe(true);
});

test("refreshing another phrase does not pause or restart the current audio", async () => {
  using play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  using pause = vi.spyOn(HTMLMediaElement.prototype, "pause");
  using view = renderPage(
    Response.json([first, second]),
    Response.json([{ ...second, tts: "https://example.test/b.mp3" }, first]),
    Response.json([first, second]),
  );
  const refresh = view.getByRole("button", { name: "Refresh English phrases" });
  (await view.findByRole("button", { name: "Replay audio" })).click();
  refresh.click();
  await view.findByText("Phrase 2 of 2");
  expect(pause).not.toHaveBeenCalled();
  flush(() => view.getByRole("switch").click());
  play.mockClear();
  refresh.click();
  await view.findByText("Phrase 1 of 2");
  expect(play).not.toHaveBeenCalled();
});

test("restoring a removed phrase does not override the new selection", async () => {
  const third = phrase("c", "Welcome!");
  using view = renderPage(
    Response.json([first, second, third]),
    Response.json([first, third]),
    Response.json([third, first, second]),
  );
  const refresh = view.getByRole("button", { name: "Refresh English phrases" });
  (await view.findByRole("button", { name: "Next phrase" })).click();
  await view.findByText(second.text);
  refresh.click();
  await view.findByText("Phrase 1 of 2");
  expect(view.getByText(first.text)).toBeTruthy();
  refresh.click();
  await view.findByText(/of 3/);
  expect(view.getByText(first.text)).toBeTruthy();
});

test("navigation stays responsive during refresh and follows the new selection when it settles", async () => {
  const third = phrase("c", "Welcome!");
  const pending = Promise.withResolvers<Response>();
  using view = renderPage(
    Response.json([first, second, third]),
    pending.promise,
  );
  const next = await view.findByRole("button", { name: "Next phrase" });
  const refresh = view.getByRole<HTMLButtonElement>("button", {
    name: "Refresh English phrases",
  });
  refresh.click();
  await waitFor(() => expect(refresh.disabled).toBe(true));
  try {
    flush(() => next.click());
    expect(view.getByText(second.text)).toBeTruthy();
    flush(() => fireEvent.keyDown(document.body, { key: "d" }));
    expect(view.getByText(third.text)).toBeTruthy();
  } finally {
    pending.resolve(Response.json([third, second, first]));
  }
  await view.findByText("Phrase 1 of 3");
  expect(view.getByText(third.text)).toBeTruthy();
});

test("an offline refresh can fail without waiting for a reconnect", async () => {
  using view = renderPage(Response.json([first, second]), Response.error());
  await view.findByText(first.text);
  onlineManager.setOnline(false);
  try {
    view.getByRole("button", { name: "Refresh English phrases" }).click();
    await view.findByRole("alert");
    flush(() => fireEvent.keyDown(document.body, { key: "d" }));
    expect(view.getByText(second.text)).toBeTruthy();
  } finally {
    onlineManager.setOnline(true);
  }
});

test("an empty refresh keeps the recorder mounted while removing phrase controls", async () => {
  using view = renderPage(
    Response.json([first, second]),
    Response.json([]),
    Response.json([second]),
  );
  const recorder = await view.findByRole("region", { name: "Voice recorder" });
  const refresh = view.getByRole("button", { name: "Refresh English phrases" });
  refresh.click();
  await view.findByText("No English phrases yet.");
  expect(view.queryByRole("region", { name: "Voice recorder" })).toBe(recorder);
  expect(view.queryByRole("region", { name: "English phrase" })).toBeNull();
  expect(fireEvent.keyDown(document.body, { key: "d" })).toBe(true);
  refresh.click();
  await view.findByText(second.text);
  expect(view.getByRole("region", { name: "Voice recorder" })).toBe(recorder);
});

test("loads and refreshes without AbortSignal.any", async () => {
  const any = Object.getOwnPropertyDescriptor(AbortSignal, "any");
  try {
    Object.defineProperty(AbortSignal, "any", {
      value: undefined,
      configurable: true,
    });
    expect(AbortSignal.any).toBeUndefined();
    using view = renderPage(Response.json([first]), Response.json([second]));
    await view.findByText(first.text);
    view.getByRole("button", { name: "Refresh English phrases" }).click();
    await view.findByText(second.text);
  } finally {
    if (any) Object.defineProperty(AbortSignal, "any", any);
    else Reflect.deleteProperty(AbortSignal, "any");
  }
});

test("cancels an in-flight request on unmount", async () => {
  const pending = Promise.withResolvers<Response>();
  using view = renderPage(pending.promise);
  await waitFor(() => expect(view.requests).toHaveLength(1));
  view.unmount();
  expect(view.requests[0].signal.aborted).toBe(true);
  pending.resolve(Response.json([]));
});
