import { expect } from "vitest";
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

// Chromium synthesizes a tap's click at release, unlike a mouse click. CDP
// expects coordinates in the outer page, not Vitest's test iframe.
export async function tap(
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
