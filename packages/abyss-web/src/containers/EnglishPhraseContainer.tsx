import { onCleanup, onSettled, Show } from "solid-js";
import {
  EnglishPhrase,
  type EnglishPhraseProps,
} from "../components/english-phrase/EnglishPhrase";
import { VoiceRecorder } from "../components/voice-recorder/VoiceRecorder";
import styles from "./EnglishPhraseContainer.module.css";

export function EnglishPhraseContainer(props: {
  phrase?: Omit<EnglishPhraseProps, "referenceRef">;
}) {
  let reference: HTMLDivElement | undefined;
  let dock!: HTMLDivElement;

  onSettled(() => {
    // The dock can also cover focused controls outside the practice area.
    const root = document.documentElement;
    let height = 0;
    const observer = new ResizeObserver(([entry]) => {
      const previous = height;
      height = entry.borderBoxSize[0].blockSize;
      root.style.setProperty("--abyss-recorder-height", `${height}px`);

      // Preserve only the portion of the reference visible before the dock grew.
      if (!previous || height <= previous || !reference?.isConnected) return;
      const { top, bottom } = reference.getBoundingClientRect();
      const oldEdge = window.innerHeight - previous;
      if (top < 0 || top >= oldEdge) return;
      const covered = Math.min(bottom, oldEdge) - (window.innerHeight - height);
      if (covered > 0) window.scrollBy(0, Math.min(top, covered));
    });
    observer.observe(dock, { box: "border-box" });
    return () => {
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
