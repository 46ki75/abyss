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
        target?: WeakRef<Element>;
      }
    | undefined;
  const repeats = new WeakMap<MouseEvent, Element | null>();
  // Treat icons as part of their button, and the zoomed image and backdrop
  // as the same dismissal target. Keep ordinary text as its own target.
  const selector = "button, a[href], dialog[open]";
  // Closing a dialog or tapping an aria-disabled control can be the first
  // click. Capture it even when no action handler runs.
  onSettled(() => {
    // Touch can synthesize both mouse events at release, after the repeat
    // window has closed. Carry the original press decision through click.
    let repeating = false;
    function record(event: MouseEvent) {
      if (event.button !== 0) return;
      if (event.type === "pointerdown") {
        if (!(event instanceof PointerEvent) || !event.isPrimary) return;
        repeating = false;
      } else if (!event.detail) return; // Keyboard or assistive activation.
      const { clientX: x, clientY: y, timeStamp: time } = event;
      const element = event.target instanceof Element ? event.target : null;
      const control = element?.closest(selector) ?? null;
      const target = control ?? element;
      const previous = last?.target?.deref();
      if (repeating || event.detail > 1) repeats.set(event, previous ?? null);
      else if (last && time - last.time < 500) {
        // A replacement can put a write control under a tap on plain text.
        // Validation can also enable a whole row without moving it.
        const hit = document.elementFromPoint(last.x, last.y);
        const displaced =
          last.disabled || previous !== (hit?.closest(selector) ?? hit);
        if (
          (control && control === previous) ||
          Math.hypot(x - last.x, y - last.y) < (displaced ? 44 : 16)
        )
          repeats.set(event, previous ?? null);
      }
      repeating = event.type !== "click" && repeats.has(event);
      if (event.type === "pointerdown") return;
      if (repeats.has(event) && target !== previous)
        onReplacement?.(event, previous, control);
      // Only a completed click starts a new repeat window.
      if (event.type === "mousedown") return;
      // A blocked tap must not authorize a third tap on its replacement.
      // Dismissing zoom is always accepted: the dialog, not its opener,
      // disappears under the next tap even with a very fast dismissal.
      const carry = repeats.has(event) && !control?.closest("dialog[open]");
      last = {
        x,
        y,
        time,
        disabled:
          control?.getAttribute("aria-disabled") === "true" ||
          (carry && !!last?.disabled),
        target: carry ? last?.target : target ? new WeakRef(target) : undefined,
      };
    }
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    window.addEventListener("pointerdown", record, options);
    window.addEventListener("mousedown", record, options);
    window.addEventListener("click", record, options);
    return () => controller.abort();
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
