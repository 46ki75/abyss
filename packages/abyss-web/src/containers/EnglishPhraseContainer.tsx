import { createEffect, onCleanup, onSettled, Show } from "solid-js";
import {
  EnglishPhrase,
  type EnglishPhraseProps,
} from "../components/english-phrase/EnglishPhrase";
import { VoiceRecorder } from "../components/voice-recorder/VoiceRecorder";
import { hasKeyboardFocus } from "../focus";
import styles from "./EnglishPhraseContainer.module.css";

export function EnglishPhraseContainer(props: {
  phrase?: EnglishPhraseProps;
  emptyRef?: () => HTMLElement | undefined;
}) {
  let reference: HTMLDivElement | undefined;
  let dock!: HTMLDivElement;

  // The dock can also cover focused controls outside the practice area.
  let previous: { edge: number; referenceY: number } | undefined;
  let visibleFocus: Element | undefined;

  function keyboardControl() {
    const focused = document.activeElement;
    if (
      hasKeyboardFocus(focused) &&
      !dock.contains(focused) &&
      focused !== reference
    )
      return focused;
  }

  // Only restore controls displaced by reflow, not by deliberate scrolling.
  function rememberFocus() {
    const focused = keyboardControl();
    const bounds = focused?.getBoundingClientRect();
    visibleFocus =
      bounds &&
      bounds.top >= 0 &&
      bounds.bottom <= dock.getBoundingClientRect().top
        ? focused
        : undefined;
  }

  function updateLayout() {
    const { height, top: edge } = dock.getBoundingClientRect();
    document.documentElement.style.setProperty(
      "--abyss-recorder-height",
      `${height}px`,
    );

    // Use document coordinates to distinguish layout shifts from user scrolling.
    const content = reference ?? props.emptyRef?.();
    const rect = content?.isConnected
      ? content.getBoundingClientRect()
      : undefined;
    const before = previous;
    previous = rect && { edge, referenceY: rect.top + window.scrollY };
    let available = rect?.top ?? 0;
    const focused = keyboardControl();
    if (focused && focused === visibleFocus) {
      const bounds = focused.getBoundingClientRect();
      if (bounds.bottom > edge || bounds.top < 0) {
        focused.scrollIntoView({ block: "nearest" });
        return;
      }
      // Don't scroll a focused link above the viewport to reveal more text.
      available = Math.min(available, Math.floor(bounds.top));
    }
    if (!rect || !before || available <= 0) return;
    const oldTop = before.referenceY - window.scrollY;
    if (oldTop < 0 || oldTop >= before.edge) return;
    const visible = Math.min(rect.height, before.edge - oldTop);
    const covered = rect.top + visible - edge;
    if (covered > 0)
      window.scrollBy(0, Math.min(available, Math.ceil(covered)));
  }

  // A refresh can move a focused link without changing the document height.
  createEffect(() => props.phrase?.spec, updateLayout, { defer: true });

  onSettled(() => {
    const root = document.documentElement;
    rememberFocus();
    updateLayout();
    // Recorder clearance also changes the document's height. Apply it outside
    // ResizeObserver delivery so the root can be measured again next frame.
    let frame: number;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updateLayout);
    });
    observer.observe(dock, { box: "border-box" });
    observer.observe(root);
    document.addEventListener("focusin", rememberFocus);
    window.addEventListener("scroll", rememberFocus);
    window.addEventListener("resize", updateLayout);
    return () => {
      document.removeEventListener("focusin", rememberFocus);
      window.removeEventListener("scroll", rememberFocus);
      window.removeEventListener("resize", updateLayout);
      cancelAnimationFrame(frame);
      observer.disconnect();
      root.style.removeProperty("--abyss-recorder-height");
    };
  });

  return (
    <div class={styles.practice}>
      <Show when={props.phrase}>
        {(phrase) => {
          onCleanup(() => {
            reference = undefined;
          });
          return (
            <EnglishPhrase
              {...phrase()}
              referenceRef={(element) => {
                reference = element;
                phrase().referenceRef?.(element);
              }}
            />
          );
        }}
      </Show>
      <div class={styles.dock} ref={dock}>
        <VoiceRecorder />
      </div>
    </div>
  );
}
