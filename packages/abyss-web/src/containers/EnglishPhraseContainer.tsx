import {
  EnglishPhrase,
  type EnglishPhraseProps,
} from "../components/english-phrase/EnglishPhrase";
import { VoiceRecorder } from "../components/voice-recorder/VoiceRecorder";
import styles from "./EnglishPhraseContainer.module.css";

export function EnglishPhraseContainer(props: EnglishPhraseProps) {
  return (
    <div class={styles.practice}>
      <EnglishPhrase {...props} />
      <VoiceRecorder />
    </div>
  );
}
