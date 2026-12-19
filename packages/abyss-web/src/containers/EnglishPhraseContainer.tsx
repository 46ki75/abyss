import { onSettled, Show } from "solid-js";
import {
  EnglishPhrase,
  type EnglishPhraseProps,
} from "../components/english-phrase/EnglishPhrase";
import { VoiceRecorder } from "../components/voice-recorder/VoiceRecorder";
import styles from "./EnglishPhraseContainer.module.css";

export function EnglishPhraseContainer(props: { phrase?: EnglishPhraseProps }) {
  let dock!: HTMLDivElement;

  onSettled(() => {
    // The dock can also cover focused controls outside the practice area.
    const root = document.documentElement;
    const observer = new ResizeObserver(([entry]) => {
      root.style.setProperty(
        "--abyss-recorder-height",
        `${entry.borderBoxSize[0].blockSize}px`,
      );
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
        {(phrase) => <EnglishPhrase {...phrase()} />}
      </Show>
      <div class={styles.dock} ref={dock}>
        <VoiceRecorder />
      </div>
    </div>
  );
}
