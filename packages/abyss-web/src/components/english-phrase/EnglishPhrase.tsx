import { ElmButton } from "@elmethis/solid";
import { Renderer, type Spec } from "@elmethis/solid-json-render";
import { elmethisBlockRegistry } from "@elmethis/solid-json-render/blocks";
import type { JSX } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  createProjection,
  createSignal,
  onCleanup,
  onSettled,
  Show,
} from "solid-js";
import { hasKeyboardFocus } from "../../focus";
import { createPointerHold } from "../../pointer";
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
  const held = createPointerHold();
  const [localAutoplay, setLocalAutoplay] = createSignal(false);
  const autoplay = createMemo(() => props.autoplayTts ?? localAutoplay());
  const source = createMemo(
    () => (props.tts ? { id: props.phraseId, src: props.tts } : undefined),
    { equals: (a, b) => a?.id === b?.id && a?.src === b?.src },
  );
  let audio: HTMLAudioElement | undefined;
  // Native autoplay has no request. A manual request can outlive the user's
  // focus or reading position, in which case its error must not pull them back.
  let playbackRequest: { focus: Element | null; scrollY: number } | undefined;
  let controls!: HTMLDivElement;
  let replay!: HTMLButtonElement;
  let toggle!: HTMLInputElement;
  let reference!: HTMLDivElement;

  function focusReference() {
    reference.tabIndex = -1;
    reference.focus({ preventScroll: true });
  }

  function revealControl(focused: Element) {
    focused.scrollIntoView({ block: "nearest" });
    // If both don't fit, keep the start of a newly displayed phrase readable.
    if (reference.getBoundingClientRect().top < 0) {
      reference.scrollIntoView({ block: "start" });
      focusReference();
    }
  }

  // A new scroll container also cancels any in-flight native keyboard pan.
  function Reference() {
    const refocus = reference?.contains(document.activeElement);
    onSettled(() => {
      if (refocus) return focusReference();
      const focused = document.activeElement;
      if (!hasKeyboardFocus(focused)) return;
      if (focused === toggle || controls.contains(focused)) {
        revealControl(focused);
      }
    });
    return (
      <div
        ref={(element) => {
          reference = element;
          props.referenceRef?.(element);
        }}
        class={styles.reference}
        onBlur={(event) => event.currentTarget.removeAttribute("tabindex")}
        role="region"
        aria-label="Reference text"
      >
        <Show when={props.spec} fallback={<p>{props.text}</p>}>
          {(spec) => {
            // Track each element by key so edits to sibling runs don't replace focused links.
            const content = createProjection(() => spec());
            return <Renderer registry={elmethisBlockRegistry} spec={content} />;
          }}
        </Show>
      </div>
    );
  }

  function playAudio() {
    playbackRequest = {
      focus: document.activeElement,
      scrollY: window.scrollY,
    };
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

    // The two widths round to CSS pixels; scrollLeft also snaps to device pixels.
    // Allow for both at the end of a native pan. D/L still advance anywhere.
    if (
      key === "ArrowRight" &&
      event.target instanceof Node &&
      reference.contains(event.target) &&
      reference.scrollWidth - reference.clientWidth - reference.scrollLeft >
        1 + 1 / window.devicePixelRatio
    ) {
      return;
    }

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
      <Show when={props.phraseId || true} keyed>
        <Reference />
      </Show>

      <label class={styles.preference}>
        <input
          ref={toggle}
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

      <div ref={controls} class={styles.controls}>
        <Show when={source()}>
          <ElmButton
            ref={replay}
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

      {/* Adding feedback below the controls keeps their positions stable. */}
      <Show when={source()} keyed>
        {({ src }) => {
          const [failure, setFailure] = createSignal<{
            request: typeof playbackRequest;
          }>();
          // Removing the alert can shorten the page and clamp scrollY mid-click.
          const [showAlert] = createSignal<boolean>(
            (visible) => !!failure() || (visible === true && !!held()),
          );
          let alert!: HTMLParagraphElement;
          createEffect(
            () => !held() && failure()?.request,
            (request) => {
              // Only the failed request may reveal its error, and only once.
              if (!request || request !== playbackRequest) return;
              playbackRequest = undefined;
              const focused = document.activeElement;
              if (
                focused !== request.focus ||
                window.scrollY !== request.scrollY
              )
                return;
              alert.scrollIntoView({ block: "nearest" });
              if (
                hasKeyboardFocus(focused) &&
                focused.getBoundingClientRect().top < 0
              ) {
                replay.focus({ preventScroll: true });
                replay.scrollIntoView({ block: "nearest" });
              }
            },
          );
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
                  playbackRequest = undefined;
                }}
                src={src}
                autoplay={autoplay()}
                preload="none"
                hidden
                onError={() => setFailure({ request: playbackRequest })}
                onPlaying={() => setFailure(undefined)}
              />
              <Show when={showAlert()}>
                <p ref={alert} role="alert">
                  Could not play audio. Try replaying or refresh the phrases.
                </p>
              </Show>
            </>
          );
        }}
      </Show>
    </section>
  );
}
