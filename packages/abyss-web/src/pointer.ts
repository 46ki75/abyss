import {
  type Accessor,
  createContext,
  createSignal,
  onSettled,
  useContext,
} from "solid-js";

export const PointerHold = createContext<Accessor<boolean> | null>(null);

/** A touch can move focus only on release, then keep :active after the click. */
export function createPointerHold() {
  const inherited = useContext(PointerHold);
  if (inherited) return inherited;

  const [held, setHeld] = createSignal(false);
  onSettled(() => {
    let pointerId: number | undefined;
    let timer: number | undefined;
    function press(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0) return;
      clearTimeout(timer);
      timer = undefined;
      pointerId = event.pointerId;
      setHeld(true);
    }
    function finish() {
      timer = undefined;
      setHeld(false);
    }
    function release(event: PointerEvent | FocusEvent) {
      if (
        pointerId === undefined ||
        ("pointerId" in event && event.pointerId !== pointerId)
      )
        return;
      pointerId = undefined;
      // The synthesized click can arrive in a later task than pointerup.
      // Keep a fallback for gestures that end without a click, e.g. a drag.
      timer = window.setTimeout(finish, event.type === "pointerup" ? 500 : 0);
    }
    function click() {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = window.setTimeout(finish);
    }
    // A load can move navigation links outside the collection, too.
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    window.addEventListener("pointerdown", press, options);
    window.addEventListener("pointerup", release, options);
    window.addEventListener("pointercancel", release, options);
    window.addEventListener("click", click, options);
    window.addEventListener("blur", release, { signal: controller.signal });
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });
  return held;
}
