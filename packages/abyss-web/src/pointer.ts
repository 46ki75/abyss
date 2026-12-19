import { createEffect, createSignal } from "solid-js";

/** Keep layout stable through click dispatch, including release outside the control. */
export function createPointerHold() {
  const [pressed, setPressed] = createSignal<number>();
  createEffect(pressed, (id) => {
    if (id === undefined) return;
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    let timer: number;
    function release(event: PointerEvent | FocusEvent) {
      if ("pointerId" in event && event.pointerId !== id) return;
      controller.abort();
      // Let the browser dispatch the click after pointerup.
      timer = window.setTimeout(() => setPressed(undefined));
    }
    window.addEventListener("pointerup", release, options);
    window.addEventListener("pointercancel", release, options);
    window.addEventListener("blur", release, { signal: controller.signal });
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });

  return {
    active: () => pressed() !== undefined,
    onPointerDown(event: PointerEvent) {
      if (event.isPrimary && event.button === 0) setPressed(event.pointerId);
    },
  };
}
