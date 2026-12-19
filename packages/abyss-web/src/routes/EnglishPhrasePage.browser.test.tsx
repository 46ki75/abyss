import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { phrase, renderPage } from "../../tests/english-phrase";
import { holdActivationKey } from "../../tests/keyboard";
import { Header } from "../components/header/Header";

const first = phrase("a", "First.");
const second = phrase("b", "Second.");
const sevenLines = phrase(
  "b",
  "One.\nTwo.\nThree.\nFour.\nFive.\nSix.\nSeven.",
);

function renderPractice(...responses: (Response | Promise<Response>)[]) {
  const view = renderPage(...responses);
  // Account for the header and navigation above the route in App.
  view.container.style.paddingTop = "10rem";
  const dockTop = () =>
    view
      .getByRole("region", { name: "Voice recorder" })
      .parentElement!.getBoundingClientRect().top;
  const clearance = (element: Element) =>
    dockTop() - element.getBoundingClientRect().bottom;
  return { ...view, dockTop, clearance };
}

// Release at the original coordinates: targeting the element again would
// move the pointer along with it, masking a canceled click.
async function clickThroughUpdate(
  button: HTMLElement,
  update: () => Promise<void>,
  clientX?: number,
) {
  const { left, top, width, height } = button.getBoundingClientRect();
  const coords = { x: clientX ?? left + width / 2, y: top + height / 2 };
  await userEvent.pointer({
    target: button,
    coords: { x: coords.x - left, y: height / 2 },
    keys: "[MouseLeft>]",
  });
  try {
    await update();
    expect(button.contains(document.elementFromPoint(coords.x, coords.y))).toBe(
      true,
    );
  } finally {
    // Playwright measures pointer offsets from the target, not the viewport.
    const body = document.body.getBoundingClientRect();
    await userEvent.pointer({
      target: document.body,
      coords: { x: coords.x - body.left, y: coords.y - body.top },
      keys: "[/MouseLeft]",
    });
  }
}

// Chromium synthesizes a tap's click at release, unlike a mouse click. CDP
// expects coordinates in the outer page, not Vitest's test iframe.
async function tap(
  target: HTMLElement,
  update?: () => Promise<void>,
  clientX?: number,
) {
  const frame = window.frameElement!.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const x =
    frame.left +
    ((clientX ?? rect.left + rect.width / 2) * frame.width) / window.innerWidth;
  const y =
    frame.top +
    ((rect.top + rect.height / 2) * frame.height) / window.innerHeight;
  const session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  try {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    try {
      await update?.();
    } finally {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
  } finally {
    await session.send("Emulation.setTouchEmulationEnabled", {
      enabled: false,
    });
  }
}

test.each([
  ["initial load", "mouse"],
  ["refresh", "mouse"],
  ["initial load", "touch"],
  ["initial load at the bottom", "touch"],
  ["refresh", "touch"],
])(
  "a delayed %s does not move a pressed navigation link (%s)",
  async (phase, pointer) => {
    const bottom = phase === "initial load at the bottom";
    if (bottom) await page.viewport(844, 280);
    else await page.viewport(568, 260);
    const activate = vi.fn((event: MouseEvent) => event.preventDefault());
    const nav = render(() => (
      <nav class="page-links">
        <a href="/" onClick={activate}>
          Bookmarks
        </a>
      </nav>
    ));
    const pending = Promise.withResolvers<Response>();
    using view =
      phase === "refresh"
        ? renderPractice(Response.json([first]), pending.promise)
        : renderPractice(pending.promise);
    if (bottom) {
      nav.container.style.paddingTop = "6rem";
      view.container.style.paddingTop = "6rem";
      window.scrollTo(0, document.documentElement.scrollHeight);
      expect(window.scrollY).toBeGreaterThan(0);
    }
    if (phase === "refresh") {
      await view.findByText(first.text);
      await userEvent.click(
        view.getByRole("button", { name: "Refresh English phrases" }),
      );
      window.scrollTo(0, 0);
    }
    const link = nav.getByRole("link", { name: "Bookmarks" });
    const collection = view.getByRole("region", { name: "English phrases" });
    const press = pointer === "touch" ? tap : clickThroughUpdate;
    await press(link, async () => {
      const top = link.getBoundingClientRect().top;
      pending.resolve(Response.json([second]));
      await expect
        .poll(() => collection.getAttribute("aria-busy"))
        .toBe("false");
      expect(link.getBoundingClientRect().top).toBe(top);
    });
    await view.findByText(second.text);
    expect(activate).toHaveBeenCalledOnce();
  },
);

test.each(["mouse", "touch"])(
  "a refresh cannot redirect a pressed Notion link to another phrase (%s)",
  async (pointer) => {
    await page.viewport(360, 640);
    const pending = Promise.withResolvers<Response>();
    using view = renderPractice(
      Response.json([first, second]),
      pending.promise,
    );
    const link = await view.findByRole("link", { name: "Open in Notion" });
    await userEvent.click(
      view.getByRole("button", { name: "Refresh English phrases" }),
    );
    const collection = view.getByRole("region", { name: "English phrases" });
    const activated: string[] = [];
    view.container.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        if (event.target instanceof HTMLAnchorElement)
          activated.push(event.target.href);
      },
      true,
    );
    const press = pointer === "touch" ? tap : clickThroughUpdate;
    await press(link, async () => {
      pending.resolve(Response.json([second]));
      await expect
        .poll(() => collection.getAttribute("aria-busy"))
        .toBe("false");
    });
    await view.findByText(second.text);
    expect(activated).toEqual([first.url]);
    expect(
      view.getByRole("link", { name: "Open in Notion" }).getAttribute("href"),
    ).toBe(second.url);
  },
);

test.each([
  ["initial load", "mouse"],
  ["initial load", "touch"],
  ["refresh", "mouse"],
  ["refresh", "touch"],
])(
  "%s survives a %s press begun on disabled Refresh",
  async (phase, pointer) => {
    await page.viewport(360, 640);
    const pending = Promise.withResolvers<Response>();
    const initial = phase === "initial load";
    using view = renderPractice(
      ...(initial ? [] : [Response.json([first])]),
      pending.promise,
      new Response(null, { status: 500 }),
    );
    const refresh = view.getByRole<HTMLButtonElement>("button", {
      name: "Refresh English phrases",
    });
    if (!initial) {
      await view.findByText(first.text);
      await userEvent.click(refresh);
    }
    const collection = view.getByRole("region", { name: "English phrases" });
    const press = pointer === "touch" ? tap : clickThroughUpdate;
    expect(refresh.getAttribute("aria-disabled")).toBe("true");
    await press(refresh, async () => {
      pending.resolve(Response.json([second]));
      await expect
        .poll(() => collection.getAttribute("aria-busy"))
        .toBe("false");
      expect(refresh.getAttribute("aria-disabled")).toBe("true");
      expect(refresh.disabled).toBe(initial);
    });
    await view.findByText(second.text);
    expect(view.requests).toHaveLength(initial ? 1 : 2);
    expect(view.getByRole("region", { name: "Voice recorder" })).toBeTruthy();
    await expect.poll(() => refresh.getAttribute("aria-disabled")).toBeNull();
    await userEvent.click(refresh);
    await view.findByRole("alert");
    expect(view.getByText(second.text)).toBeTruthy();
  },
);

test.each(["Enter", "Space"] as const)(
  "holding %s on a busy Refresh button does not start a second refresh",
  async (key) => {
    const pending = Promise.withResolvers<Response>();
    using view = renderPractice(
      Response.json([first]),
      pending.promise,
      new Response(null, { status: 500 }),
    );
    await view.findByText(first.text);
    const refresh = view.getByRole("button", {
      name: "Refresh English phrases",
    });
    refresh.focus();
    await userEvent.keyboard("{Enter}");
    expect(refresh.getAttribute("aria-disabled")).toBe("true");
    await holdActivationKey(key, async () => {
      pending.resolve(Response.json([second]));
      await view.findByText(second.text);
    });
    expect(document.activeElement).toBe(refresh);
    expect(view.requests).toHaveLength(2);
    await userEvent.keyboard(`[${key}]`);
    await view.findByRole("alert");
    expect(view.requests).toHaveLength(3);
  },
);

test.each(["failure", "recovery"])(
  "a refresh %s does not cancel a pending Next click",
  async (result) => {
    await page.viewport(360, 640);
    const pending = Promise.withResolvers<Response>();
    const items = () => Response.json([first, second]);
    const failure = () => new Response(null, { status: 500 });
    using view = renderPractice(
      items(),
      ...(result === "recovery" ? [failure()] : []),
      pending.promise,
    );
    const next = await view.findByRole("button", { name: "Next phrase" });
    const refresh = view.getByRole("button", {
      name: "Refresh English phrases",
    });
    if (result === "recovery") {
      await userEvent.click(refresh);
      await view.findByRole("alert");
    }
    await userEvent.click(refresh);
    const collection = view.getByRole("region", { name: "English phrases" });
    expect(collection.getAttribute("aria-busy")).toBe("true");
    await clickThroughUpdate(next, async () => {
      pending.resolve(result === "failure" ? failure() : items());
      await expect
        .poll(() => collection.getAttribute("aria-busy"))
        .toBe("false");
    });
    await view.findByText(second.text);
    await expect
      .poll(() => !!view.queryByRole("alert"))
      .toBe(result === "failure");
  },
);

test("a fast successful touch retry reveals the phrase above the recorder", async () => {
  await page.viewport(568, 320);
  using view = renderPractice(
    new Response(null, { status: 500 }),
    Response.json([first]),
  );
  await view.findByRole("alert");
  await tap(view.getByRole("button", { name: "Refresh English phrases" }));
  const text = await view.findByText(first.text);
  await expect.poll(() => view.clearance(text)).toBeGreaterThanOrEqual(0);
});

test("a failed keyboard retry reveals an existing error above the recorder", async () => {
  await page.viewport(568, 280);
  const failure = () => new Response(null, { status: 500 });
  using view = renderPractice(Response.json([first]), failure(), failure());
  view.container.style.paddingTop = "9rem";
  await view.findByText(first.text);
  const refresh = view.getByRole("button", { name: "Refresh English phrases" });
  await userEvent.click(refresh);
  const error = await view.findByRole("alert");
  // Let the resize observer finish preserving the reference before scrolling.
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  expect(view.clearance(error)).toBeGreaterThanOrEqual(0);
  await userEvent.keyboard("{Home}");
  await expect.poll(() => window.scrollY).toBe(0);
  expect(view.clearance(refresh)).toBeGreaterThanOrEqual(0);
  expect(view.clearance(error)).toBeLessThan(0);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => view.requests.length).toBe(3);
  await expect
    .poll(() => view.clearance(view.getByRole("alert")))
    .toBeGreaterThanOrEqual(0);
  expect(document.activeElement).toBe(refresh);
  expect(refresh.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
});

test("one click retries even when the previous refresh error is below the dock", async () => {
  await page.viewport(568, 280);
  using view = renderPractice(
    Response.json([first]),
    new Response(null, { status: 500 }),
    Response.json([second]),
  );
  view.container.style.paddingTop = "9rem";
  await view.findByText(first.text);
  const refresh = view.getByRole("button", { name: "Refresh English phrases" });
  await userEvent.click(refresh);
  const error = await view.findByRole("alert");
  await userEvent.click(
    view.getByRole("checkbox", { name: "Autoplay recording" }),
  );
  await userEvent.keyboard("{Home}");
  await expect.poll(() => window.scrollY).toBe(0);
  expect(view.clearance(refresh)).toBeGreaterThanOrEqual(0);
  expect(view.clearance(error)).toBeLessThan(0);
  await userEvent.click(refresh);
  await view.findByText(second.text);
  expect(view.requests).toHaveLength(3);
});

test.each(["initial load", "refresh", "empty refresh"])(
  "a delayed %s leaves keyboard navigation outside practice alone",
  async (phase) => {
    await page.viewport(568, 260);
    const nav = render(() => (
      <nav class="page-links">
        <a href="/">Bookmarks</a>
        <a href="/english-phrase/">English phrases</a>
      </nav>
    ));
    const pending = Promise.withResolvers<Response>();
    using view =
      phase === "initial load"
        ? renderPractice(pending.promise)
        : renderPractice(Response.json([first]), pending.promise);
    if (phase !== "initial load") {
      await view.findByText(first.text);
      await userEvent.click(
        view.getByRole("button", { name: "Refresh English phrases" }),
      );
    }
    nav.getByRole("link", { name: "English phrases" }).focus();
    await userEvent.tab({ shift: true });
    const bookmarks = nav.getByRole("link", { name: "Bookmarks" });
    expect(document.activeElement).toBe(bookmarks);
    const before = window.scrollY;
    const empty = phase === "empty refresh";
    pending.resolve(Response.json(empty ? [] : [second]));
    await view.findByText(empty ? "No English phrases yet." : second.text);
    expect(document.activeElement).toBe(bookmarks);
    expect(window.scrollY).toBe(before);
    expect(bookmarks.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  },
);

test.each([
  ["phrase", 260],
  ["empty", 260],
  ["phrase", 230],
] as const)(
  "a keyboard retry keeps focus, ignores duplicate requests, and reveals the %s result at %i px",
  async (result, height) => {
    await page.viewport(568, height);
    const pending = Promise.withResolvers<Response>();
    const failure = () => new Response(null, { status: 500 });
    const nav = render(() => <a href="/">Bookmarks</a>);
    using view = renderPractice(
      failure(),
      pending.promise,
      Response.json(result === "phrase" ? [first] : []),
      failure(),
    );
    // Leave room for Refresh, but not its feedback, above the recorder.
    view.container.style.paddingTop = "7rem";
    await view.findByRole("alert");
    const refresh = view.getByRole("button", {
      name: "Refresh English phrases",
    });
    nav.getByRole("link").focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(refresh);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => view.requests.length).toBe(2);
    await userEvent.keyboard("{Enter}[Space]");
    expect(view.requests).toHaveLength(2);
    pending.resolve(failure());
    await view.findByRole("alert");
    expect(document.activeElement).toBe(refresh);
    await userEvent.keyboard("{Enter}");
    const feedback = await view.findByText(
      result === "phrase" ? first.text : "No English phrases yet.",
    );
    expect(view.requests).toHaveLength(3);
    expect(document.activeElement).toBe(refresh);
    await expect.poll(() => view.clearance(feedback)).toBeGreaterThanOrEqual(0);
    expect(refresh.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    await userEvent.tab({ shift: true });
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    const alert = await view.findByRole("alert");
    expect(document.activeElement).toBe(refresh);
    await expect.poll(() => view.clearance(alert)).toBeGreaterThanOrEqual(0);
    expect(refresh.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  },
);

test("short viewports keep the next phrase and focused link above the recorder", async () => {
  await page.viewport(568, 320);
  using microphone = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
  using view = renderPractice(Response.json([first, second]));
  expect(
    view.clearance(await view.findByText(first.text)),
  ).toBeGreaterThanOrEqual(0);
  window.scrollTo(0, 0);
  await userEvent.keyboard("d");
  const text = await view.findByText(second.text);
  expect(view.clearance(text)).toBeGreaterThanOrEqual(0);

  const before = view.dockTop();
  await userEvent.click(view.getByRole("button", { name: "Start recording" }));
  await view.findByRole("alert");
  expect(microphone).toHaveBeenCalledOnce();
  await expect.poll(view.dockTop).toBeLessThan(before);
  await expect.poll(() => view.clearance(text)).toBeGreaterThanOrEqual(0);
  window.scrollTo(0, 0);
  view
    .getByRole("button", { name: "Refresh English phrases" })
    .focus({ preventScroll: true });
  await userEvent.tab();
  const link = view.getByRole("link", { name: "Open in Notion" });
  expect(link.getAttribute("href")).toBe(second.url);
  expect(document.activeElement).toBe(link);
  expect(view.clearance(link)).toBeGreaterThanOrEqual(0);
});

test("rotation and a refresh error do not push visible text behind the recorder", async () => {
  await page.viewport(320, 568);
  using view = renderPractice(Response.json([first]), Response.error());
  const text = await view.findByText(first.text);
  expect(view.clearance(text)).toBeGreaterThan(0);
  await page.viewport(568, 320);
  await expect.poll(() => view.clearance(text)).toBeGreaterThanOrEqual(0);
  await userEvent.click(
    view.getByRole("button", { name: "Refresh English phrases" }),
  );
  await view.findByRole("alert");
  await expect.poll(() => view.clearance(text)).toBeGreaterThanOrEqual(0);
});

test("the empty result stays visible when the recorder expands and refresh returns no phrases", async () => {
  await page.viewport(568, 320);
  using microphone = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
  using view = renderPractice(Response.json([]), Response.json([]));
  const empty = await view.findByText("No English phrases yet.");
  const before = view.dockTop();
  expect(view.clearance(empty)).toBeGreaterThanOrEqual(0);
  await userEvent.click(view.getByRole("button", { name: "Start recording" }));
  await view.findByRole("alert");
  expect(microphone).toHaveBeenCalledOnce();
  await expect.poll(view.dockTop).toBeLessThan(before);
  await expect.poll(() => view.clearance(empty)).toBeGreaterThanOrEqual(0);
  await userEvent.click(
    view.getByRole("button", { name: "Refresh English phrases" }),
  );
  await expect.poll(() => view.requests.length).toBe(2);
  await expect
    .poll(() =>
      view
        .getByRole("region", { name: "English phrases" })
        .getAttribute("aria-busy"),
    )
    .toBe("false");
  expect(
    view.clearance(view.getByText("No English phrases yet.")),
  ).toBeGreaterThanOrEqual(0);
});

test.each(["mouse", "touch"])(
  "a %s press during microphone permission cannot stop newly granted capture",
  async (pointer) => {
    await page.viewport(1024, 640);
    const permission = Promise.withResolvers<MediaStream>();
    const context = new AudioContext();
    const { stream } = context.createMediaStreamDestination();
    using microphone = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockReturnValue(permission.promise);
    using stop = vi.spyOn(MediaRecorder.prototype, "stop");
    try {
      using view = renderPractice(Response.json([first]));
      const button = await view.findByRole("button", {
        name: "Start recording",
      });
      await userEvent.click(button);
      await view.findByText("Waiting for microphone access…");
      expect(button.getAttribute("aria-disabled")).toBe("true");
      const press = pointer === "touch" ? tap : clickThroughUpdate;
      // Press the button itself, not the spinner that disappears on grant.
      await press(
        button,
        async () => {
          permission.resolve(stream);
          await view.findByRole("button", { name: "Stop recording" });
        },
        button.getBoundingClientRect().left + 4,
      );
      expect(microphone).toHaveBeenCalledOnce();
      expect(stop).not.toHaveBeenCalled();
      expect(stream.active).toBe(true);
      await userEvent.click(button);
      await view.findByRole("button", { name: "Start recording" });
      expect(stop).toHaveBeenCalledOnce();
      expect(stream.active).toBe(false);
    } finally {
      await context.close();
    }
  },
);

test.each(["first", "replacement"])(
  "granting permission during an autoplay tap preserves the target for a %s recording",
  async (capture) => {
    await page.viewport(360, 480);
    const context = new AudioContext();
    const initial = context.createMediaStreamDestination();
    const tone = context.createOscillator();
    tone.connect(initial);
    tone.start();
    const { stream } = context.createMediaStreamDestination();
    const permission = Promise.withResolvers<MediaStream>();
    using microphone = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockReturnValue(permission.promise);
    try {
      using view = renderPractice(Response.json([first, second]));
      const button = await view.findByRole("button", {
        name: "Start recording",
      });
      if (capture === "replacement") {
        microphone.mockResolvedValueOnce(initial.stream);
        await userEvent.click(button);
        await view.findByRole("button", { name: "Stop recording" });
        await userEvent.click(button);
        await view.findByLabelText("Recorded audio");
      }
      await userEvent.click(button);
      await view.findByText("Waiting for microphone access…");
      const toggle = view.getByRole<HTMLInputElement>("checkbox", {
        name: "Autoplay recording",
      });
      const top = toggle.getBoundingClientRect().top;
      await tap(toggle, async () => {
        permission.resolve(stream);
        await view.findByText("Recording…");
        expect(button.getAttribute("aria-label")).toBe("Stop recording");
        expect(button.getAttribute("aria-disabled")).toBeNull();
        expect(toggle.getBoundingClientRect().top).toBe(top);
      });
      expect(toggle.checked).toBe(false);
      expect(view.getByText(first.text)).toBeTruthy();
      await expect
        .poll(() => view.queryByLabelText("Recorded audio"))
        .toBeNull();
      await userEvent.click(button);
      await view.findByRole("button", { name: "Start recording" });
      expect(stream.active).toBe(false);
    } finally {
      await context.close();
    }
  },
);

test.each(["Replay audio", "Stop recording"])(
  "finishing capture during a %s tap cannot start another recording",
  async (target) => {
    if (target === "Replay audio") await page.viewport(360, 480);
    else await page.viewport(1024, 640);
    const context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    const { stream } = destination;
    const tone = context.createOscillator();
    tone.connect(destination);
    tone.start();
    using microphone = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockResolvedValue(stream);
    using play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue();
    const stop = MediaRecorder.prototype.stop;
    let recorder!: MediaRecorder;
    using stopping = vi
      .spyOn(MediaRecorder.prototype, "stop")
      .mockImplementationOnce(function (this: MediaRecorder) {
        recorder = this;
      });
    try {
      using view = renderPractice(
        Response.json([
          { ...first, tts: "https://example.test/audio.mp3" },
          second,
        ]),
      );
      const replay = await view.findByRole("button", { name: "Replay audio" });
      await userEvent.click(
        view.getByRole("button", { name: "Start recording" }),
      );
      const button = await view.findByRole("button", {
        name: "Stop recording",
      });
      await userEvent.click(button);
      await view.findByText("Preparing playback…");
      expect(stopping).toHaveBeenCalledOnce();
      // Press the part of Replay directly above the microphone button.
      const { left, width } = button.getBoundingClientRect();
      await tap(
        target === "Replay audio" ? replay : button,
        async () => {
          const ended = new Promise((resolve) =>
            recorder.addEventListener("stop", resolve, { once: true }),
          );
          stop.call(recorder);
          await ended;
          expect(stream.active).toBe(false);
          await new Promise(requestAnimationFrame);
        },
        left + width / 2,
      );
      expect(microphone).toHaveBeenCalledOnce();
      if (target === "Replay audio") expect(play).toHaveBeenCalledOnce();
      await view.findByLabelText("Recorded audio");
      await view.findByRole("button", { name: "Start recording" });
    } finally {
      await context.close();
    }
  },
);

test("an empty collection keeps Refresh above the expanded recorder after rotation", async () => {
  await page.viewport(320, 568);
  using microphone = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
  using view = renderPractice(Response.json([]));
  const start = await view.findByRole("button", { name: "Start recording" });
  await userEvent.click(start);
  await view.findByRole("alert");
  expect(microphone).toHaveBeenCalledOnce();
  await userEvent.tab({ shift: true });
  const refresh = view.getByRole("button", { name: "Refresh English phrases" });
  expect(document.activeElement).toBe(refresh);
  await page.viewport(568, 260);
  await expect
    .poll(() => view.clearance(refresh))
    .toBeGreaterThanOrEqual(parseFloat(getComputedStyle(refresh).outlineWidth));
  expect(document.activeElement).toBe(refresh);
});

test("preserving the reference on rotation does not hide the focused Notion link", async () => {
  await page.viewport(320, 568);
  using view = renderPractice(Response.json([sevenLines]));
  const link = await view.findByRole("link", { name: "Open in Notion" });
  view.getByRole("button", { name: "Refresh English phrases" }).focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(link);
  await page.viewport(568, 320);
  const reference = view.getByRole("region", { name: "Reference text" });
  await expect
    .poll(() => reference.getBoundingClientRect().top)
    .toBeLessThan(view.dockTop());
  expect(document.activeElement).toBe(link);
  expect(link.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(view.clearance(link)).toBeGreaterThanOrEqual(0);
});

test.each(["visible", "scrolled past"])(
  "rotation respects a focused inline link that was %s",
  async (state) => {
    await page.viewport(320, 568);
    const linked = phrase("a", "Here");
    linked.spec.elements = {
      root: {
        type: "Paragraph",
        props: {},
        children: ["before", "link", "after"],
      },
      before: {
        type: "RichText",
        props: { text: "Here is a sentence. ".repeat(20) },
      },
      link: { type: "LinkText", props: { text: linked.text, href: "/notes" } },
      after: {
        type: "RichText",
        props: { text: " More text for the reader.".repeat(20) },
      },
    };
    using view = renderPractice(Response.json([linked]));
    (await view.findByRole("link", { name: "Open in Notion" })).focus();
    await userEvent.tab();
    const link = view.getByRole("link", { name: linked.text });
    expect(document.activeElement).toBe(link);
    expect(link.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    if (state === "scrolled past") {
      const scrolled = new Promise<void>((resolve) =>
        window.addEventListener("scroll", () => resolve(), { once: true }),
      );
      window.scrollBy(0, 380);
      await scrolled;
      expect(link.getBoundingClientRect().bottom).toBeLessThan(0);
    }
    await page.viewport(568, 320);
    expect(document.activeElement).toBe(link);
    if (state === "visible") {
      await expect
        .poll(() => link.getBoundingClientRect().top)
        .toBeGreaterThanOrEqual(0);
      expect(view.clearance(link)).toBeGreaterThanOrEqual(0);
    } else {
      expect(link.getBoundingClientRect().bottom).toBeLessThan(0);
    }
  },
);

test("keyboard navigation keeps Next visible or focuses the start of a long phrase", async () => {
  await page.viewport(360, 480);
  using view = renderPractice(
    Response.json([
      first,
      phrase("b", "Three.\nFour.\nFive."),
      phrase("c", "Long text. ".repeat(300)),
    ]),
  );
  (await view.findByRole("switch")).focus();
  await userEvent.tab();
  const next = view.getByRole("button", { name: "Next phrase" });
  await userEvent.keyboard("{Enter}");
  await view.findByText("Phrase 2 of 3");
  expect(document.activeElement).toBe(next);
  expect(view.clearance(next)).toBeGreaterThanOrEqual(0);
  await userEvent.keyboard("{Enter}");
  await view.findByText("Phrase 3 of 3");
  const reference = view.getByRole("region", { name: "Reference text" });
  expect(document.activeElement).toBe(reference);
  expect(reference.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(reference.getBoundingClientRect().top).toBeLessThan(view.dockTop());
});

test("advancing with the autoplay switch focused keeps it above the dock", async () => {
  await page.viewport(568, 320);
  using view = renderPractice(
    Response.json([first, phrase("b", "One.\nTwo.\nThree.\nFour.\nFive.")]),
  );
  (await view.findByRole("link", { name: "Open in Notion" })).focus();
  await userEvent.tab();
  const toggle = view.getByRole("switch");
  expect(document.activeElement).toBe(toggle);
  await userEvent.keyboard("{ArrowRight}");
  await view.findByText("Phrase 2 of 2");
  expect(document.activeElement).toBe(toggle);
  const ring = getComputedStyle(toggle);
  expect(view.clearance(toggle)).toBeGreaterThanOrEqual(
    parseFloat(ring.outlineWidth) + parseFloat(ring.outlineOffset),
  );
});

test("an autoplay failure keeps keyboard focus and the start of the new phrase visible", async () => {
  await page.viewport(568, 320);
  using view = renderPractice(
    Response.json([
      first,
      {
        ...phrase("b", "Hi.\nHello."),
        tts: new URL("/invalid-audio", location.href).href,
      },
    ]),
  );
  (await view.findByRole("link", { name: "Open in Notion" })).focus();
  await userEvent.tab();
  await userEvent.keyboard("[Space]");
  await userEvent.tab();
  const next = view.getByRole("button", { name: "Next phrase" });
  expect(document.activeElement).toBe(next);
  await userEvent.keyboard("{Enter}");
  await view.findByRole("alert");
  const reference = view.getByRole("region", { name: "Reference text" });
  expect([reference, next]).toContain(document.activeElement);
  expect(view.clearance(document.activeElement!)).toBeGreaterThanOrEqual(0);
  expect(reference.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
});

async function pendingAutoplay(
  view: ReturnType<typeof renderPractice>,
  name: string,
) {
  // Hold the native error until the user has navigated.
  const holdError = (event: Event) => event.stopPropagation();
  view.container.addEventListener("error", holdError, true);
  (await view.findByRole("switch")).click();
  await userEvent.keyboard("{ArrowRight}");
  await view.findByText("Phrase 2 of 2");
  const audio = view.container.querySelector("audio")!;
  expect(audio.autoplay).toBe(true);
  view.getByRole("link", { name: "Open in Notion" }).focus();
  await userEvent.tab();
  if (name === "Replay audio" || name === "Next phrase") await userEvent.tab();
  if (name === "Next phrase") await userEvent.tab();
  const role =
    name === "Link" ? "link" : name === "Autoplay TTS" ? "switch" : "button";
  const control = view.getByRole(role, { name });
  expect(document.activeElement).toBe(control);
  return {
    control,
    async fail() {
      view.container.removeEventListener("error", holdError, true);
      audio.dispatchEvent(new Event("error"));
      await view.findByRole("alert");
      expect(document.activeElement).toBe(control);
    },
  };
}

test.each(["Autoplay TTS", "Replay audio", "Next phrase"])(
  "a late autoplay failure respects focus moved to %s",
  async (name) => {
    await page.viewport(568, 320);
    using view = renderPractice(
      Response.json([
        first,
        { ...sevenLines, tts: new URL("/invalid-audio", location.href).href },
      ]),
    );
    const { control, fail } = await pendingAutoplay(view, name);
    const before = window.scrollY;
    await fail();
    expect(window.scrollY).toBeGreaterThanOrEqual(before);
    await expect.poll(() => view.clearance(control)).toBeGreaterThanOrEqual(0);
  },
);

test.each([
  ["autoplay", "Autoplay TTS"],
  ["autoplay", "Replay audio"],
  ["autoplay", "Next phrase"],
  ["autoplay", "Link"],
  ["replay", "Replay audio"],
])(
  "a delayed %s error does not undo Home after focusing %s",
  async (action, name) => {
    await page.viewport(360, 640);
    const long = phrase("b", "Long text. ".repeat(100));
    if (name === "Link") {
      long.spec.elements.b = {
        type: "Paragraph",
        props: {},
        children: ["word", "link"],
      };
      long.spec.elements.link = {
        type: "LinkText",
        props: { text: "Link", href: "/notes" },
      };
    }
    using view = renderPractice(
      Response.json([
        first,
        { ...long, tts: new URL("/invalid-audio", location.href).href },
      ]),
    );
    const { control, fail } = await pendingAutoplay(view, name);
    if (action === "replay") await userEvent.keyboard("{Enter}");
    expect(window.scrollY).toBeGreaterThan(0);
    await userEvent.keyboard("{Home}");
    await expect.poll(() => window.scrollY).toBe(0);
    await fail();
    // Run the container's layout check even when the test iframe's root size is fixed.
    window.dispatchEvent(new Event("resize"));
    expect(document.activeElement).toBe(control);
    expect(window.scrollY).toBe(0);
  },
);

test("a global shortcut moves focus to the phrase if it scrolls the header out of view", async () => {
  await page.viewport(568, 320);
  const header = render(() => <Header />);
  using view = renderPractice(Response.json([first, second]));
  await view.findByText(first.text);
  view.getByRole("button", { name: "Refresh English phrases" }).focus();
  await userEvent.tab({ shift: true });
  expect(document.activeElement).toBe(
    header.getByRole("button", { name: /Switch to/ }),
  );
  await userEvent.keyboard("{ArrowRight}");
  await view.findByText(second.text);
  expect(document.activeElement).toBe(
    view.getByRole("region", { name: "Reference text" }),
  );
});

test("a late refresh failure does not undo End while reading a long phrase", async () => {
  await page.viewport(360, 640);
  const pending = Promise.withResolvers<Response>();
  const nav = render(() => <a href="/">Bookmarks</a>);
  using view = renderPractice(
    Response.json([phrase("a", "Long phrase. ".repeat(150))]),
    pending.promise,
  );
  await view.findByRole("switch");
  nav.getByRole("link").focus();
  await userEvent.tab();
  const refresh = view.getByRole("button", { name: "Refresh English phrases" });
  expect(document.activeElement).toBe(refresh);
  await userEvent.keyboard("{Enter}{End}");
  await expect
    .poll(
      () =>
        document.documentElement.scrollHeight -
        window.innerHeight -
        window.scrollY,
    )
    .toBeLessThan(1);
  const before = window.scrollY;
  expect(before).toBeGreaterThan(window.innerHeight);
  pending.resolve(new Response(null, { status: 500 }));
  await view.findByRole("alert");
  window.dispatchEvent(new Event("resize"));
  expect(document.activeElement).toBe(refresh);
  expect(window.scrollY).toBeGreaterThanOrEqual(before);
});

test.each(["reorder", "edit trailing text"])(
  "refresh keeps focus on an unchanged inline link (%s)",
  async (change) => {
    const linked = phrase("a", "One Two before.");
    linked.spec.elements = {
      root: { type: "Paragraph", props: {}, children: ["one", "two", "tail"] },
      one: { type: "LinkText", props: { text: "One ", href: "/one" } },
      two: { type: "LinkText", props: { text: "Two", href: "/two" } },
      tail: { type: "RichText", props: { text: " before." } },
    };
    const pending = Promise.withResolvers<Response>();
    using view = renderPractice(
      Response.json([linked, second]),
      pending.promise,
    );
    const link = await view.findByRole("link", { name: "Two" });
    await userEvent.click(
      view.getByRole("button", { name: "Refresh English phrases" }),
    );
    view.getByRole("link", { name: "One" }).focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(link);
    if (change === "reorder") {
      pending.resolve(Response.json([phrase("c", "Third."), linked, second]));
      await view.findByText("Phrase 2 of 3");
    } else {
      linked.text = "One Two after.";
      linked.spec.elements.tail = {
        type: "RichText",
        props: { text: " after." },
      };
      pending.resolve(Response.json([linked, second]));
      await view.findByText("after.");
    }
    expect(document.activeElement).toBe(link);
    await userEvent.tab();
    expect(document.activeElement).toBe(view.getByRole("switch"));
  },
);

test("a same-height text update keeps the focused inline link above the recorder", async () => {
  await page.viewport(360, 640);
  function linked(lines: number) {
    const item = phrase("a", "Here");
    item.spec.elements = {
      root: {
        type: "Paragraph",
        props: {},
        children: ["before", "link", "after"],
      },
      before: { type: "RichText", props: { text: "Before.\n".repeat(lines) } },
      link: { type: "LinkText", props: { text: item.text, href: "/notes" } },
      after: {
        type: "RichText",
        props: { text: "\nAfter.".repeat(12 - lines) },
      },
    };
    return item;
  }
  const pending = Promise.withResolvers<Response>();
  using view = renderPractice(Response.json([linked(6)]), pending.promise);
  const link = await view.findByRole("link", { name: "Here" });
  await userEvent.click(
    view.getByRole("button", { name: "Refresh English phrases" }),
  );
  view.getByRole("link", { name: "Open in Notion" }).focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(link);
  expect(view.clearance(link)).toBeGreaterThanOrEqual(0);
  const height = document.documentElement.scrollHeight;
  pending.resolve(Response.json([linked(10)]));
  await view.findByText("After. After.");
  expect(document.documentElement.scrollHeight).toBe(height);
  expect(document.activeElement).toBe(link);
  await expect.poll(() => view.clearance(link)).toBeGreaterThanOrEqual(0);
});

test("a delayed refresh cannot cover the focused Next button", async () => {
  await page.viewport(360, 480);
  const pending = Promise.withResolvers<Response>();
  using view = renderPractice(Response.json([first, second]), pending.promise);
  const next = await view.findByRole("button", { name: "Next phrase" });
  await userEvent.click(
    view.getByRole("button", { name: "Refresh English phrases" }),
  );
  view.getByRole("switch").focus();
  await userEvent.tab();
  pending.resolve(Response.json([phrase("a", "Three.\nFour.\nFive."), second]));
  await view.findByText(/Three/);
  await expect.poll(() => view.clearance(next)).toBeGreaterThanOrEqual(0);
  expect(document.activeElement).toBe(next);
});

test.each(["link", "empty"])(
  "focus survives a pending refresh that removes the current control (%s)",
  async (change) => {
    const linked = phrase("a", "Inline link");
    linked.spec.elements.word = {
      type: "LinkText",
      props: { text: linked.text, href: "/hello" },
    };
    const pending = Promise.withResolvers<Response>();
    using view = renderPractice(
      Response.json([linked, second]),
      pending.promise,
    );
    const link = await view.findByRole("link", { name: linked.text });
    await userEvent.click(
      view.getByRole("button", { name: "Refresh English phrases" }),
    );
    link.focus();
    if (change === "empty") await userEvent.tab();
    const empty = change === "empty";
    pending.resolve(Response.json(empty ? [] : [first, second]));
    await view.findByText(empty ? "No English phrases yet." : first.text);
    const target = empty
      ? view.getByRole("status")
      : view.getByRole("region", { name: "Reference text" });
    expect(document.activeElement).toBe(target);
  },
);

test("advancing from a focused replay button to a silent phrase preserves keyboard focus", async () => {
  using view = renderPractice(
    Response.json([
      { ...first, tts: "https://example.test/audio.mp3" },
      second,
    ]),
  );
  (await view.findByRole("switch")).focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Replay audio" }),
  );
  await userEvent.keyboard("{ArrowRight}");
  await view.findByText(second.text);
  expect([
    view.getByRole("button", { name: "Next phrase" }),
    view.getByRole("region", { name: "Reference text" }),
  ]).toContain(document.activeElement);
});

test.each(["switch", "link"])(
  "failed playback from a focused %s keeps the error and keyboard focus visible",
  async (target) => {
    await page.viewport(360, 640);
    using view = renderPractice(
      Response.json([
        {
          ...phrase("a", "Long text. ".repeat(170)),
          tts: new URL("/invalid-audio", location.href).href,
        },
      ]),
    );
    (await view.findByRole("link", { name: "Open in Notion" })).focus();
    if (target === "switch") await userEvent.tab();
    await userEvent.keyboard(target === "switch" ? "[Space]" : "w");
    const alert = await view.findByRole("alert");
    expect(view.clearance(alert)).toBeGreaterThanOrEqual(0);
    expect(alert.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    const focused = document.activeElement!;
    expect(focused).not.toBe(document.body);
    expect(focused.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    expect(view.clearance(focused)).toBeGreaterThanOrEqual(0);
    if (target === "switch") {
      expect(focused).toBe(view.getByRole("switch"));
      await userEvent.keyboard("[Space]");
      expect(view.getByRole<HTMLInputElement>("switch").checked).toBe(false);
    } else {
      expect(focused).toBe(view.getByRole("button", { name: "Replay audio" }));
    }
  },
);

test.each(["failure", "recovery"])(
  "audio %s cannot move Next out from under a pressed pointer",
  async (result) => {
    await page.viewport(360, result === "failure" ? 640 : 480);
    using play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue();
    using view = renderPractice(
      Response.json([
        { ...first, tts: "https://example.test/audio.mp3" },
        second,
      ]),
    );
    const replay = await view.findByRole("button", { name: "Replay audio" });
    await userEvent.click(replay);
    expect(play).toHaveBeenCalledOnce();
    const next = view.getByRole("button", { name: "Next phrase" });
    const audio = view.container.querySelector("audio")!;
    if (result === "recovery") {
      audio.dispatchEvent(new Event("error"));
      await view.findByRole("alert");
      expect(window.scrollY).toBeGreaterThan(0);
      await userEvent.click(replay);
      expect(play).toHaveBeenCalledTimes(2);
    }
    await clickThroughUpdate(next, async () => {
      audio.dispatchEvent(
        new Event(result === "failure" ? "error" : "playing"),
      );
      await new Promise(requestAnimationFrame);
      if (result === "failure") expect(view.getByRole("alert")).toBeTruthy();
    });
    await view.findByText(second.text);
  },
);

test.each(["immediate", "delayed"])(
  "touch replay respects the current tap on %s failure",
  async (timing) => {
    await page.viewport(360, 480);
    using play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue();
    using view = renderPractice(
      Response.json([
        { ...first, tts: "https://example.test/audio.mp3" },
        second,
      ]),
    );
    const replay = await view.findByRole("button", { name: "Replay audio" });
    if (timing === "immediate") await tap(replay);
    else await userEvent.click(replay);
    expect(play).toHaveBeenCalledOnce();
    const fail = async () => {
      view.container.querySelector("audio")!.dispatchEvent(new Event("error"));
      return view.findByRole("alert");
    };
    if (timing === "immediate") {
      const alert = await fail();
      await expect.poll(() => view.clearance(alert)).toBeGreaterThanOrEqual(0);
    } else {
      const next = view.getByRole("button", { name: "Next phrase" });
      await tap(next, async () => {
        const before = window.scrollY;
        await fail();
        expect(window.scrollY).toBe(before);
      });
      await view.findByText(second.text);
    }
  },
);

test("a handled audio error does not scroll selected words out of view", async () => {
  await page.viewport(360, 480);
  using play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  using view = renderPractice(
    Response.json([{ ...sevenLines, tts: "https://example.test/audio.mp3" }]),
  );
  const text = await view.findByRole("region", { name: "Reference text" });
  const audio = view.container.querySelector("audio")!;
  await userEvent.keyboard("w");
  audio.dispatchEvent(new Event("error"));
  await view.findByRole("alert");
  expect(window.scrollY).toBeGreaterThan(0);
  await userEvent.keyboard("{Home}");
  await expect.poll(() => window.scrollY).toBe(0);
  const { left, top } = text.getBoundingClientRect();
  await userEvent.dblClick(document.body, {
    position: { x: left + 22, y: top + 20 },
  });
  await new Promise(requestAnimationFrame);
  expect(window.getSelection()?.toString()).toBe("One");
  expect(play).toHaveBeenCalledOnce();
  expect(window.scrollY).toBe(0);
  await userEvent.keyboard("w");
  expect(play).toHaveBeenCalledTimes(2);
  audio.dispatchEvent(new Event("error"));
  await expect.poll(() => window.scrollY).toBeGreaterThan(0);
});

test("a delayed replay error does not interrupt later keyboard navigation", async () => {
  await page.viewport(568, 320);
  using play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const nav = render(() => <a href="/">Bookmarks</a>);
  using view = renderPractice(
    Response.json([{ ...first, tts: "https://example.test/audio.mp3" }]),
  );
  (await view.findByRole("switch")).focus();
  await userEvent.keyboard("w");
  expect(play).toHaveBeenCalledOnce();
  view.getByRole("button", { name: "Refresh English phrases" }).focus();
  await userEvent.tab({ shift: true });
  const link = nav.getByRole("link", { name: "Bookmarks" });
  expect(document.activeElement).toBe(link);
  const before = window.scrollY;
  view.container.querySelector("audio")!.dispatchEvent(new Event("error"));
  await view.findByRole("alert");
  expect(document.activeElement).toBe(link);
  expect(window.scrollY).toBe(before);
});

test("a replay failure cannot leave focus on just the padding of a navigation link", async () => {
  await page.viewport(640, 350);
  const nav = render(() => (
    <nav class="home page-links" style={{ "min-height": "auto" }}>
      <a href="/">Bookmarks</a>
    </nav>
  ));
  using view = renderPractice(
    Response.json([
      { ...first, tts: new URL("/invalid-audio", location.href).href },
    ]),
  );
  view.container.classList.add("home");
  view.container.style.paddingTop = "0";
  await view.findByText(first.text);
  view.getByRole("button", { name: "Refresh English phrases" }).focus();
  await userEvent.tab({ shift: true });
  const link = nav.getByRole("link", { name: "Bookmarks" });
  expect(document.activeElement).toBe(link);
  await userEvent.keyboard("{ArrowUp}");
  const alert = await view.findByRole("alert");
  expect(view.clearance(alert)).toBeGreaterThanOrEqual(0);
  expect(
    document.activeElement!.getBoundingClientRect().top,
  ).toBeGreaterThanOrEqual(0);
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Replay audio" }),
  );
});

test("a focused practice button stays visible after rotation", async () => {
  await page.viewport(320, 568);
  using view = renderPractice(Response.json([first, second]));
  (await view.findByRole("switch")).focus();
  await userEvent.tab();
  const next = view.getByRole("button", { name: "Next phrase" });
  await page.viewport(568, 320);
  await expect.poll(() => view.clearance(next)).toBeGreaterThanOrEqual(0);
  expect(document.activeElement).toBe(next);
});

test.each(["button", "shortcut"])(
  "a playback failure stays visible after replay by %s",
  async (method) => {
    if (method === "shortcut") await page.viewport(568, 320);
    else await page.viewport(360, 480);
    using play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue();
    using view = renderPractice(
      Response.json([{ ...first, tts: "https://example.test/audio.mp3" }]),
    );
    const replay = await view.findByRole("button", { name: "Replay audio" });
    if (method === "button") {
      view.getByRole("switch").focus();
      await userEvent.tab();
      expect(document.activeElement).toBe(replay);
    }
    const focused = document.activeElement;
    await userEvent.keyboard(method === "button" ? "{Enter}" : "{ArrowUp}");
    expect(play).toHaveBeenCalledOnce();
    view.container.querySelector("audio")!.dispatchEvent(new Event("error"));
    const alert = await view.findByRole("alert");
    expect(document.activeElement).toBe(focused);
    const check = method === "button" ? replay : alert;
    await expect.poll(() => view.clearance(check)).toBeGreaterThanOrEqual(0);
    expect(alert.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  },
);

test("advancing from the bottom of a long phrase reveals the start of the next one", async () => {
  await page.viewport(360, 600);
  using view = renderPractice(
    Response.json([
      phrase("a", "First phrase. ".repeat(150)),
      phrase("b", "Next phrase. ".repeat(200)),
    ]),
  );
  const next = await view.findByRole("button", { name: "Next phrase" });
  const reference = view.getByRole("region", { name: "Reference text" });
  window.scrollTo(0, document.documentElement.scrollHeight);
  expect(reference.getBoundingClientRect().top).toBeLessThan(0);
  await userEvent.click(next);
  await view.findByText("Phrase 2 of 2");
  const top = view
    .getByRole("region", { name: "Reference text" })
    .getBoundingClientRect().top;
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top).toBeLessThan(view.dockTop());
});
