import { onSettled, Show } from "solid-js";
import {
  EnglishPhrase,
  type EnglishPhraseProps,
} from "../components/english-phrase/EnglishPhrase";
import { VoiceRecorder } from "../components/voice-recorder/VoiceRecorder";
import styles from "./EnglishPhraseContainer.module.css";

export function EnglishPhraseContainer(props: { phrase?: EnglishPhraseProps }) {
  let practice!: HTMLDivElement;
  let dock!: HTMLDivElement;

  onSettled(() => {
    // Playback controls and microphone errors can make the dock wrap.
    const observer = new ResizeObserver(([entry]) => {
      practice.style.setProperty(
        "--recorder-height",
        `${entry.borderBoxSize[0].blockSize}px`,
      );
    });
    observer.observe(dock, { box: "border-box" });
    return () => observer.disconnect();
  });

  return (
    <div class={styles.practice} ref={practice}>
      <Show when={props.phrase}>
        {(phrase) => <EnglishPhrase {...phrase()} />}
      </Show>
      <div class={styles.dock} ref={dock}>
        <VoiceRecorder />
      </div>
    </div>
  );
}
