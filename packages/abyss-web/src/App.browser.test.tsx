import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { blocks, card } from "../tests/anki";
import { phrase } from "../tests/english-phrase";
import { tapAt } from "../tests/pointer";
import App from "./App";
import { api } from "./openapi/client";

function renderRoute(path: string) {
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
      view.getByRole("link", { name: "Bookmarks" }).click();
      await view.findByText("No bookmarks yet.");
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

test("repeated navigation taps cannot start recording on a cached phrase page", async () => {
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
    const record = await view.findByRole("button", { name: "Start recording" });
    expect(record.contains(document.elementFromPoint(x, y))).toBe(true);
    await tapAt(x, y, undefined, start + 0.421);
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
});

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

test.each([0, 24])(
  "a second tap on Anki with %ipx drift cannot create a card when cached content scrolls New under the link",
  async (drift) => {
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
    await tapAt(x - drift, y, undefined, start + 0.421);
    expect(view.requests).toEqual(["GET", "GET", "GET"]);
    expect(open).not.toHaveBeenCalled();
  },
);
