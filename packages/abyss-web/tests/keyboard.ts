import { cdp } from "vitest/browser";

/** Hold a native button activation across an asynchronous UI update. */
export async function holdActivationKey(
  key: "Enter" | "Space",
  update: () => Promise<void>,
) {
  const session = cdp();
  const input =
    key === "Enter"
      ? { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }
      : { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " };
  await session.send("Input.dispatchKeyEvent", { type: "keyDown", ...input });
  try {
    await update();
    // Enter clicks on repeat; Space clicks on release.
    if (key === "Enter") {
      await session.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        ...input,
        autoRepeat: true,
      });
    }
  } finally {
    await session.send("Input.dispatchKeyEvent", { type: "keyUp", ...input });
  }
}
