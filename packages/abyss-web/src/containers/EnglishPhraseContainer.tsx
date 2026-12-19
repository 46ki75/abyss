import { onCleanup, onSettled, Show } from "solid-js";
import {
  EnglishPhrase,
  type EnglishPhraseProps,
} from "../components/english-phrase/EnglishPhrase";
import { VoiceRecorder } from "../components/voice-recorder/VoiceRecorder";
import styles from "./EnglishPhraseContainer.module.css";

export function EnglishPhraseContainer(props: { phrase?: EnglishPhraseProps }) {
  let reference: HTMLDivElement | undefined;
  let dock!: HTMLDivElement;

  onSettled(() => {
    // The dock can also cover focused controls outside the practice area.
    const root = document.documentElement;
    let previous: { edge: number; referenceY: number } | undefined;
    function updateLayout() {
      const { height, top: edge } = dock.getBoundingClientRect();
      root.style.setProperty("--abyss-recorder-height", `${height}px`);
      if (!reference?.isConnected) {
        previous = undefined;
        return;
      }

      // Use document coordinates to distinguish layout shifts from user scrolling.
      const rect = reference.getBoundingClientRect();
      const before = previous;
      previous = { edge, referenceY: rect.top + window.scrollY };
      if (!before) return;
      let available = rect.top;
      const focused = document.activeElement;
      if (
        focused?.matches(":focus-visible") &&
        !dock.contains(focused) &&
        focused !== reference
      ) {
        const bounds = focused.getBoundingClientRect();
        if (bounds.bottom > edge) {
          focused.scrollIntoView({ block: "nearest" });
          return;
        }
        // Don't scroll a focused link above the viewport to reveal more text.
        available = Math.min(available, Math.floor(bounds.top));
      }
      if (available <= 0) return;
      const oldTop = before.referenceY - window.scrollY;
      if (oldTop < 0 || oldTop >= before.edge) return;
      const visible = Math.min(rect.height, before.edge - oldTop);
      const covered = rect.top + visible - edge;
      if (covered > 0)
        window.scrollBy(0, Math.min(available, Math.ceil(covered)));
    }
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
    window.addEventListener("resize", updateLayout);
    return () => {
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
