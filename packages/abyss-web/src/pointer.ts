import {
  type Accessor,
  createContext,
  createSignal,
  onSettled,
  useContext,
} from "solid-js";

/** Keep the original press and the first tap across route changes. */
export const PointerGuards = createContext<{
  held: Accessor<Node | null>;
  repeated: (event: MouseEvent, replacement?: Element) => boolean;
} | null>(null);

/** A second tap can hit a replacement control with a fresh click count. */
export function createRepeatClickGuard(
  onReplacement?: (
    event: MouseEvent,
    previous: Element | undefined,
    control: Element | null,
  ) => void,
) {
  const inherited = useContext(PointerGuards);
  if (inherited) return inherited.repeated;

  let last:
    | {
        x: number;
        y: number;
        time: number;
        disabled: boolean;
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
      // The zoomed image and its backdrop both dismiss the dialog.
      const control =
        event.target instanceof Element
          ? event.target.closest("button, a[href], dialog[open]")
          : null;
      const previous = last?.control?.deref();
      if (event.detail > 1) repeats.set(event, previous ?? null);
      else if (last && time - last.time < 500) {
        // A cached route may move a control, and validation can enable a
        // whole row of previously disabled actions without moving them.
        const displaced =
          last.disabled ||
          (last.control &&
            !previous?.contains(document.elementFromPoint(last.x, last.y)));
        if (
          (control && control === previous) ||
          Math.hypot(x - last.x, y - last.y) < (displaced ? 44 : 16)
        )
          repeats.set(event, previous ?? null);
      }
      if (repeats.has(event) && control !== previous)
        onReplacement?.(event, previous, control);
      // Detect repeats before native focus changes, but only a completed
      // click starts a new repeat window.
      if (event.type === "mousedown") return;
      last = {
        x,
        y,
        time,
        disabled:
          control?.getAttribute("aria-disabled") === "true" ||
          (repeats.has(event) && !!last?.disabled),
        // A blocked tap must not authorize a third tap on its replacement.
        control: repeats.has(event)
          ? last?.control
          : control
            ? new WeakRef(control)
            : undefined,
      };
    }
    window.addEventListener("mousedown", record, true);
    window.addEventListener("click", record, true);
    return () => {
      window.removeEventListener("mousedown", record, true);
      window.removeEventListener("click", record, true);
    };
  });
  // A disclosure or media button can legitimately be toggled twice. Only
  // suppress it if it replaced the original control under the pointer.
  return (event: MouseEvent, replacement?: Element) =>
    repeats.has(event) && repeats.get(event) !== replacement;
}

/** The original press target through click dispatch. Touch can retarget on release. */
export function createPointerHold() {
  const inherited = useContext(PointerGuards);
  if (inherited) return inherited.held;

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
