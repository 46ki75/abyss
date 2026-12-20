import { afterEach, expect } from "vitest";
import { cdp, userEvent } from "vitest/browser";

// Release at the original coordinates: targeting the element again would
// move the pointer along with it, masking a canceled click.
export async function clickThroughUpdate(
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

export function tap(
  target: HTMLElement,
  update?: () => Promise<void>,
  clientX?: number,
) {
  const rect = target.getBoundingClientRect();
  return tapAt(
    clientX ?? rect.left + rect.width / 2,
    rect.top + rect.height / 2,
    update,
  );
}

// Chromium keeps its tap count across tests in the same iframe. Separate
// gestures without sleeping or changing the intervals within a test.
let lastRelease = 0;
let offset = 0;
afterEach(() => {
  offset = Math.max(0, lastRelease + 1 - Date.now() / 1000);
});

// Chromium synthesizes a tap's click at release, unlike a mouse click. CDP
// expects coordinates in the outer page, not Vitest's test iframe.
export async function tapAt(
  clientX: number,
  clientY: number,
  update?: () => Promise<void>,
  timestamp?: number,
  duration = 0.012,
) {
  const frame = window.frameElement!.getBoundingClientRect();
  const x = frame.left + (clientX * frame.width) / window.innerWidth;
  const y = frame.top + (clientY * frame.height) / window.innerHeight;
  const session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  try {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      timestamp: (timestamp ?? Date.now() / 1000) + offset,
      touchPoints: [{ x, y }],
    });
    try {
      await update?.();
    } finally {
      lastRelease =
        (timestamp === undefined ? Date.now() / 1000 : timestamp + duration) +
        offset;
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        timestamp: lastRelease,
        touchPoints: [],
      });
    }
  } finally {
    await session.send("Emulation.setTouchEmulationEnabled", {
      enabled: false,
    });
  }
}
