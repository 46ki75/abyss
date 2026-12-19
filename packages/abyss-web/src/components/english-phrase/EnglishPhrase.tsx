import { ElmButton } from "@elmethis/solid";
import { Renderer, type Spec } from "@elmethis/solid-json-render";
import { elmethisBlockRegistry } from "@elmethis/solid-json-render/blocks";
import type { JSX } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
  Show,
} from "solid-js";
import styles from "./EnglishPhrase.module.css";

const replayKeys = ["ArrowUp", "w", "k"];
const nextKeys = ["ArrowRight", "d", "l"];

export interface EnglishPhraseProps {
  phraseId?: string;
  text: string;
  referenceRef?: (element: HTMLDivElement) => void;
  spec?: Spec | null;
  tts?: string | null;
  /** Supply with onAutoplayTtsChange to retain the preference across keyed phrases. */
  autoplayTts?: boolean;
  onAutoplayTtsChange?: (enabled: boolean) => void;
  onNext?: () => void;
  class?: string;
  style?: JSX.CSSProperties;
}

export function EnglishPhrase(props: EnglishPhraseProps) {
  const [localAutoplay, setLocalAutoplay] = createSignal(false);
  const autoplay = createMemo(() => props.autoplayTts ?? localAutoplay());
  const source = createMemo(
    () => (props.tts ? { id: props.phraseId, src: props.tts } : undefined),
    { equals: (a, b) => a?.id === b?.id && a?.src === b?.src },
  );
  let audio: HTMLAudioElement | undefined;
  let controls!: HTMLDivElement;

  function playAudio() {
    // A media element with a failed source won't retry on play() alone.
    if (audio?.error) audio.load();
    void audio?.play().catch(() => {
      // Browsers can block autoplay. Manual replay is still available.
    });
  }

  function replayAudio() {
    if (!audio) return;
    audio.currentTime = 0;
    playAudio();
  }

  // Native autoplay handles new clips. Preference changes affect the current clip.
  createEffect(
    autoplay,
    (enabled) => {
      if (enabled) playAudio();
      else audio?.pause();
    },
    { defer: true },
  );

  function handleShortcut(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.repeat ||
      event.isComposing
    ) {
      return;
    }

    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    let action: (() => void) | undefined;
    if (audio && replayKeys.includes(key)) {
      action = replayAudio;
    } else if (nextKeys.includes(key)) {
      action = props.onNext;
    }
    if (!action) return;

    // Leave text editing, selection and native media seeking to the focused control.
    if (
      event.target instanceof Element &&
      event.target.closest(
        'input:not([type="checkbox"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="slider"], [role="spinbutton"], audio, video',
      )
    ) {
      return;
    }

    event.preventDefault();
    action();
  }

  onSettled(() => {
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  });

  return (
    <section
      class={[styles.phrase, props.class]}
      style={props.style}
      aria-label="English phrase"
    >
      <div
        ref={(element) => props.referenceRef?.(element)}
        class={styles.reference}
        role="region"
        aria-label="Reference text"
      >
        <Show when={props.spec} fallback={<p>{props.text}</p>}>
          {(spec) => (
            <Renderer registry={elmethisBlockRegistry} spec={spec()} />
          )}
        </Show>
      </div>

      <label class={styles.preference}>
        <input
          type="checkbox"
          role="switch"
          checked={autoplay()}
          onChange={(event) => {
            const enabled = event.currentTarget.checked;
            setLocalAutoplay(enabled);
            props.onAutoplayTtsChange?.(enabled);
          }}
        />
        Autoplay TTS
      </label>

      <Show when={source()} keyed>
        {({ src }) => {
          const [failed, setFailed] = createSignal(false);
          let alert!: HTMLParagraphElement;
          createEffect(failed, (showError) => {
            if (!showError) return;
            const focused = document.activeElement;
            const target =
              focused && controls.contains(focused) ? focused : alert;
            target.scrollIntoView({ block: "nearest" });
          });
          let clip: HTMLAudioElement | undefined;
          onCleanup(() => {
            if (!clip) return;
            clip.pause();
            // Pausing alone keeps downloading the previous phrase.
            clip.removeAttribute("src");
            clip.load();
            if (audio === clip) audio = undefined;
          });
          return (
            <>
              <audio
                ref={(element) => {
                  clip = audio = element;
                }}
                src={src}
                autoplay={autoplay()}
                preload="none"
                hidden
                onError={() => setFailed(true)}
                onPlaying={() => setFailed(false)}
              />
              <Show when={failed()}>
                <p ref={alert} role="alert">
                  Could not play audio. Try replaying or refresh the phrases.
                </p>
              </Show>
            </>
          );
        }}
      </Show>

      <div ref={controls} class={styles.controls}>
        <Show when={source()}>
          <ElmButton
            type="button"
            onClick={replayAudio}
            aria-keyshortcuts={replayKeys.join(" ")}
            title="Replay audio (↑, w, or k)"
          >
            Replay audio
          </ElmButton>
        </Show>
        <Show when={props.onNext} keyed>
          {(onNext) => (
            <ElmButton
              type="button"
              primary
              onClick={onNext}
              aria-keyshortcuts={nextKeys.join(" ")}
              title="Next phrase (→, d, or l)"
            >
              Next phrase
            </ElmButton>
          )}
        </Show>
      </div>
    </section>
  );
}
