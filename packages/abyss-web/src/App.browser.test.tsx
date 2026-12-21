import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { blocks, card } from "../tests/anki";
import { queue } from "../tests/anki-page";
import { phrase } from "../tests/english-phrase";
import { tap, tapAt } from "../tests/pointer";
import App from "./App";
import { isCenterVisible } from "./focus";
import { api } from "./openapi/client";

function renderRoute(
  path: string,
  anki?: (path: string) => Response | Promise<Response>,
) {
  const url = location.href;
  const root = document.documentElement;
  const size = root.style.fontSize;
  const requests: string[] = [];
  const stub = {
    onRequest({ request }: { request: Request }) {
      requests.push(request.method);
      if (request.method !== "GET") return Response.json(card(2));
      const path = new URL(request.url).pathname;
      if (path.endsWith("/bookmark")) return Response.json([]);
      if (path.endsWith("/english-phrase"))
        return Response.json([phrase("a", "Hello")]);
      if (anki) return anki(path);
      if (path.endsWith("/blocks"))
        return Response.json(blocks("First line\nSecond line"));
      return Response.json({ items: [card(1)], next_cursor: null });
    },
  };
  api.use(stub);
  history.replaceState(null, "", path);
  root.style.fontSize = "22px";
  const view = render(() => <App />);
  return {
    ...view,
    requests,
    async revisit(name: string, x: number, y: number) {
      view.getByRole("link", { name: "Home" }).click();
      await view.findByText("No bookmarks yet.");
      // Stack the links to reproduce a reflow that puts the destination's
      // controls under the first tap, independent of the compact icon row.
      view.getByRole("navigation", { name: "Main" }).style.cssText =
        "grid-row: 2; grid-column: 1 / -1; flex-direction: column";
      const link = view.getByRole("link", { name });
      expect(link.contains(document.elementFromPoint(x, y))).toBe(true);
      const start = Date.now() / 1000;
      await tapAt(x, y, undefined, start);
      return start;
    },
    [Symbol.dispose]() {
      view.unmount();
      api.eject(stub);
      root.style.fontSize = size;
      history.replaceState(null, "", url);
    },
  };
}

test("tapping adjacent header icons switches routes without replacing the header", async () => {
  await page.viewport(480, 844);
  using view = renderRoute("/");
  await view.findByText("No bookmarks yet.");
  const header = view.getByRole("banner");
  for (const name of ["English phrases", "Anki", "Home"]) {
    const link = view.getByRole("link", { name });
    await tap(link);
    await expect.poll(() => link.getAttribute("aria-current")).toBe("page");
    expect(view.getByRole("banner") === header).toBe(true);
  }
  await view.findByText("No bookmarks yet.");
});

test("keyboard route focus does not hide the start of a replacement Anki card", async () => {
  await page.viewport(390, 740);
  const last = Promise.withResolvers<Response>();
  const long = "Line\n".repeat(70);
  const first = card(1);
  let pages = 0;
  using view = renderRoute("/", (path) => {
    if (path.endsWith("/blocks"))
      return Response.json(
        blocks(
          (path.includes(first.page_id) ? "Preview" : "Final") + "\n" + long,
        ),
      );
    return pages++ ? last.promise : queue([first, card(2, false)], "next");
  });
  await view.findByText("No bookmarks yet.");
  view.getByRole("link", { name: "Anki" }).focus();
  await userEvent.keyboard("{Enter}");
  await view.findByText(/Preview/);
  const main = view.getByRole("main");
  expect(document.activeElement === main).toBe(true);
  expect(main.matches(":focus-visible")).toBe(true);
  for (let i = 0; i < 2; i++) {
    const end = new Promise<void>((resolve) =>
      window.addEventListener("scrollend", () => resolve(), { once: true }),
    );
    await userEvent.keyboard("{PageDown}");
    await end;
  }
  expect(isCenterVisible(view.getByRole("heading", { name: "Front" }))).toBe(
    false,
  );
  last.resolve(queue([first]));
  await view.findByText(/Final/);
  expect(isCenterVisible(view.getByText("Not due yet"))).toBe(true);
  expect(isCenterVisible(view.getByRole("heading", { name: "Front" }))).toBe(
    true,
  );
});

test.each([
  [375, 568, 180, 170, "Anki"],
  [375, 480, 329, 181, "Refresh English phrases"],
  [360, 240, 185, 181, "Autoplay recording"],
] as const)(
  "navigation at %i × %i cannot redirect a second tap at %i,%i to %s",
  async (w, h, x, y, target) => {
    await page.viewport(w, h);
    using view = renderRoute("/english-phrase/");
    await view.findByRole("button", { name: "Start recording" });
    const start = await view.revisit("English phrases", x, y);
    const autoplay = await view.findByRole<HTMLInputElement>("checkbox", {
      name: "Autoplay recording",
    });
    const control =
      target === "Autoplay recording"
        ? autoplay.closest("label")!
        : view.getByRole(target === "Anki" ? "link" : "button", {
            name: target,
          });
    expect(control.contains(document.elementFromPoint(x, y))).toBe(true);
    await tapAt(x, y, undefined, start + 0.421);
    expect(location.pathname).toBe("/english-phrase/");
    expect(autoplay.checked).toBe(true);
    expect(view.requests).toEqual(["GET", "GET"]);
    await tapAt(x, y, undefined, start + 1.2);
    if (target === "Anki")
      await view.findByRole("button", { name: "Show answer" });
    else if (target === "Autoplay recording") {
      expect(autoplay.checked).toBe(false);
      await tapAt(x, y, undefined, start + 1.4);
      expect(autoplay.checked).toBe(true);
    } else expect(view.requests).toHaveLength(3);
  },
);

test.each([0.012, 0.14])(
  "a repeated navigation tap held for %ss cannot start recording on a cached phrase page",
  async (duration) => {
    await page.viewport(320, 256);
    const context = new AudioContext();
    const { stream } = context.createMediaStreamDestination();
    using microphone = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockResolvedValue(stream);
    using startRecording = vi.spyOn(MediaRecorder.prototype, "start");
    try {
      using view = renderRoute("/english-phrase/");
      await view.findByRole("button", { name: "Start recording" });
      const x = 90;
      const y = 173;
      const start = await view.revisit("English phrases", x, y);
      const record = await view.findByRole("button", {
        name: "Start recording",
      });
      expect(record.contains(document.elementFromPoint(x, y))).toBe(true);
      await tapAt(x, y, undefined, start + 0.421, duration);
      expect(microphone).not.toHaveBeenCalled();
      await tapAt(x, y, undefined, start + 0.62);
      expect(view.requests).toEqual(["GET", "GET"]);
      expect(microphone).not.toHaveBeenCalled();
      expect(startRecording).not.toHaveBeenCalled();
      expect(document.activeElement === record).toBe(false);
      await tapAt(x, y, undefined, start + 1.2);
      await view.findByRole("button", { name: "Stop recording" });
      expect(startRecording).toHaveBeenCalledOnce();
      await tapAt(x, y, undefined, start + 1.4);
      await view.findByRole("button", { name: "Start recording" });
      expect(stream.active).toBe(false);
    } finally {
      await context.close();
    }
  },
);

test("dragging off a repeated navigation press cannot arm the cached recorder for Enter", async () => {
  await page.viewport(320, 256);
  using microphone = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockRejectedValue(new Error());
  using view = renderRoute("/english-phrase/");
  await view.findByRole("button", { name: "Start recording" });
  await view.revisit("English phrases", 90, 173);
  const button = await view.findByRole("button", { name: "Start recording" });
  expect(button.contains(document.elementFromPoint(90, 173))).toBe(true);
  await userEvent.pointer({ target: button, keys: "[MouseLeft>]" });
  await userEvent.pointer({
    target: view.getByText("Autoplay recording"),
    keys: "[/MouseLeft]",
  });
  await userEvent.keyboard("{Enter}");
  expect(microphone).not.toHaveBeenCalled();
  expect(document.activeElement === button).toBe(false);
});

test("repeated navigation taps cannot open the cached phrase's Notion link", async () => {
  await page.viewport(375, 400);
  using view = renderRoute("/english-phrase/");
  const name = "Open in Notion";
  await view.findByRole("link", { name });
  const x = 245;
  const y = 170;
  const start = await view.revisit("English phrases", x, y);
  const link = await view.findByRole("link", { name });
  expect(link.contains(document.elementFromPoint(x, y))).toBe(true);
  const opened: string[] = [];
  function intercept(event: MouseEvent) {
    if (link.contains(event.target as Node) && !event.defaultPrevented) {
      event.preventDefault();
      opened.push(link.getAttribute("href")!);
    }
  }
  window.addEventListener("click", intercept);
  try {
    await tapAt(x, y, undefined, start + 0.421);
    await tapAt(x, y, undefined, start + 0.62);
    expect(opened).toEqual([]);
    expect(document.activeElement === link).toBe(false);
    await tapAt(x, y, undefined, start + 1.2);
    expect(opened).toEqual(["https://notion.test/a"]);
  } finally {
    window.removeEventListener("click", intercept);
  }
});

test.each([
  [0, 0.012],
  [24, 0.012],
  [24, 0.14],
])(
  "a second tap on Anki with %ipx drift held for %ss cannot create a card when cached content scrolls New under the link",
  async (drift, duration) => {
    await page.viewport(375, 667);
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    using view = renderRoute("/anki/");
    await view.findByRole("button", { name: "Show answer" });
    const x = 110;
    const y = 230;
    const start = await view.revisit("Anki", x, y);
    await view.findByRole("button", { name: "Show answer" });
    const create = view.getByRole("button", { name: "New" });
    expect(create.contains(document.elementFromPoint(x - drift, y))).toBe(true);
    await tapAt(x - drift, y, undefined, start + 0.421, duration);
    expect(view.requests).toEqual(["GET", "GET", "GET"]);
    expect(open).not.toHaveBeenCalled();
  },
);
