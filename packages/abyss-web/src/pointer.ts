import {
  type Accessor,
  createContext,
  createSignal,
  onSettled,
  useContext,
} from "solid-js";

/** A second tap can hit a replacement control with a fresh click count. */
export function createRepeatClickGuard() {
  let last:
    | {
        x: number;
        y: number;
        time: number;
        bounds?: DOMRect;
        control?: WeakRef<Element>;
      }
    | undefined;
  const repeats = new WeakMap<MouseEvent, Element | null>();
  // Closing a dialog or tapping an aria-disabled control can be the first
  // click. Capture it even when no action handler runs.
  onSettled(() => {
    function record(event: MouseEvent) {
      if (!event.detail) return; // Keyboard or assistive activation.
      const { clientX: x, clientY: y, timeStamp: time } = event;
      // A finger can move enough to reset the native click count. Allow
      // drift within one touch target, not the full width of Show answer.
      const control =
        event.target instanceof Element
          ? event.target.closest("button, a[href]")
          : null;
      const previous = last?.control?.deref();
      const area = last?.bounds;
      const inside =
        area &&
        x >= area.left &&
        x <= area.right &&
        y >= area.top &&
        y <= area.bottom;
      if (
        event.detail > 1 ||
        (last &&
          time - last.time < 500 &&
          ((control && control === previous) ||
            Math.hypot(x - last.x, y - last.y) < (inside ? 44 : 16)))
      )
        repeats.set(event, previous ?? null);
      last = {
        x,
        y,
        time,
        bounds: control?.getBoundingClientRect(),
        control: control ? new WeakRef(control) : undefined,
      };
    }
    window.addEventListener("click", record, true);
    return () => window.removeEventListener("click", record, true);
  });
  // A disclosure or media button can legitimately be toggled twice. Only
  // suppress it if it replaced the original control under the pointer.
  return (event: MouseEvent, replacement?: Element) =>
    repeats.has(event) && repeats.get(event) !== replacement;
}

export const PointerHold = createContext<Accessor<Node | null> | null>(null);

/** The original press target through click dispatch. Touch can retarget on release. */
export function createPointerHold() {
  const inherited = useContext(PointerHold);
  if (inherited) return inherited;

  const [held, setHeld] = createSignal<Node | null>(null);
  onSettled(() => {
    let pointerId: number | undefined;
    let timer: number | undefined;
    function press(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0) return;
      clearTimeout(timer);
      timer = undefined;
      pointerId = event.pointerId;
      setHeld(event.target instanceof Node ? event.target : document);
    }
    function finish() {
      timer = undefined;
      setHeld(null);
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
