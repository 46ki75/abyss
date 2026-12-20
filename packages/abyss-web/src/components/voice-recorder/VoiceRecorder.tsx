import { ElmButton, ElmMdiIcon } from "@elmethis/solid";
import { mdiMicrophone, mdiStop } from "@mdi/js";
import { createSignal, onCleanup, Show } from "solid-js";
import { createPointerHold, createRepeatClickGuard } from "../../pointer";
import styles from "./VoiceRecorder.module.css";

const statuses = {
  idle: "",
  requesting: "Waiting for microphone access…",
  recording: "Recording…",
  stopping: "Preparing playback…",
};

export function VoiceRecorder() {
  const [phase, setPhase] = createSignal<keyof typeof statuses>("idle");
  const [recording, setRecording] = createSignal<Blob>();
  const [autoplay, setAutoplay] = createSignal(true);
  const [error, setError] = createSignal<string>();
  let button!: HTMLButtonElement;
  let playback: HTMLAudioElement | undefined;
  let recorder: MediaRecorder | undefined;
  let stream: MediaStream | undefined;
  let disposed = false;

  function releaseMicrophone() {
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== "inactive") recorder.stop();
      recorder = undefined;
    }
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
  }

  onCleanup(() => {
    disposed = true;
    releaseMicrophone();
  });

  function fail(message: string) {
    releaseMicrophone();
    setPhase("idle");
    setError(message);
  }

  async function start() {
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError("Recording requires a supported browser on HTTPS or localhost.");
      return;
    }

    setError(undefined);
    setPhase("requesting");
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Permission may arrive after the recorder has unmounted.
      if (disposed) {
        releaseMicrophone();
        return;
      }

      recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      recorder.onstop = () => {
        releaseMicrophone();
        setPhase("idle");
        if (chunks.length) {
          setRecording(new Blob(chunks, { type: chunks[0].type }));
        } else {
          setError("No audio was captured. Try recording again.");
        }
      };
      recorder.onerror = () => fail("Recording failed. Try again.");
      recorder.start();
      if (document.activeElement === playback) button.focus();
      setRecording(undefined);
      setPhase("recording");
    } catch {
      if (!disposed) {
        fail(
          stream
            ? "Recording failed. Try again."
            : "Could not access the microphone. Check microphone permissions and make sure a microphone is connected.",
        );
      }
    }
  }

  // Release tracks immediately, but don't move Start under a pending tap
  // when playback or an error appears. Never defer showing active capture.
  const held = createPointerHold();
  const repeated = createRepeatClickGuard();
  const snapshot = () => ({
    phase: phase(),
    recording: recording(),
    error: error(),
  });
  const [display] = createSignal<ReturnType<typeof snapshot>>((previous) =>
    phase() === "idle" && held() && previous ? previous : snapshot(),
  );

  // Permission may arrive during a tap. Keep the space occupied by the
  // longer waiting status and old player, but retire the actual clip now.
  const [waiting] = createSignal<{ player: boolean } | undefined>(
    (previous) => {
      if (held()) return previous;
      if (phase() === "requesting") return { player: !!recording() };
    },
  );
  const reserve = () => (phase() === "recording" ? waiting() : undefined);

  // Enter clicks on every keydown. Space clicks on keyup, by which time
  // a stream ending on its own may have changed Stop back to Start.
  let keyPhase: keyof typeof statuses | undefined;
  let pointerPhase: keyof typeof statuses | undefined;
  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!event.repeat) keyPhase = display().phase;
    else if (event.key === "Enter") event.preventDefault();
  }

  function toggleRecording(event: MouseEvent) {
    // The same button can change from disabled Start to Stop during a press.
    const intended = event.detail ? pointerPhase : keyPhase;
    if (event.detail) {
      pointerPhase = undefined;
      if (!intended || !button.contains(held())) return;
    } else {
      // Let Space release normally; canceling keyup leaves the button pressed.
      keyPhase = undefined;
    }
    if (intended && intended !== phase()) return;
    if (display().phase !== phase()) return;
    if (phase() === "idle") {
      // On a cached route the recorder can replace a tapped header link.
      // Never suppress Stop or a deliberate retry on the same button.
      if (repeated(event, button)) {
        if (document.activeElement === button) button.blur();
        return;
      }
      void start();
    } else if (phase() === "recording" && recorder?.state === "recording") {
      setPhase("stopping");
      recorder.stop();
    }
  }

  const busy = () =>
    display().phase === "requesting" || display().phase === "stopping";
  const showStop = () =>
    display().phase === "recording" || display().phase === "stopping";
  const label = () => (showStop() ? "Stop recording" : "Start recording");

  return (
    <section class={styles.recorder} aria-label="Voice recorder">
      <ElmButton
        ref={button}
        class={styles.record}
        type="button"
        primary
        aria-label={label()}
        title={label()}
        onClick={toggleRecording}
        onPointerDown={(event) => {
          if (event.isPrimary && event.button === 0)
            pointerPhase = display().phase;
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          keyPhase = undefined;
        }}
        isLoading={busy()}
        aria-disabled={busy() ? "true" : undefined}
      >
        <ElmMdiIcon
          path={showStop() ? mdiStop : mdiMicrophone}
          size="1.25rem"
        />
      </ElmButton>
      <label>
        <input
          type="checkbox"
          checked={autoplay()}
          onChange={(event) => setAutoplay(event.currentTarget.checked)}
        />
        Autoplay recording
      </label>
      <p class={styles.status} aria-live="polite">
        <Show when={reserve()}>
          <span class={styles.placeholder} aria-hidden="true">
            {statuses.requesting}
          </span>
        </Show>
        <Show when={statuses[display().phase]}>
          {(message) => <span>{message()}</span>}
        </Show>
      </p>
      <Show when={reserve()?.player}>
        <audio class={styles.placeholder} aria-hidden="true" controls />
      </Show>
      <Show when={display().recording} keyed>
        {(clip) => {
          const src = URL.createObjectURL(clip);
          onCleanup(() => {
            playback?.pause();
            playback = undefined;
            URL.revokeObjectURL(src);
          });
          return (
            <audio
              ref={playback}
              src={src}
              controls
              autoplay={autoplay()}
              aria-label="Recorded audio"
              onError={() =>
                setError("Could not play the recording. Try recording again.")
              }
            />
          );
        }}
      </Show>
      <Show when={display().error}>
        <p role="alert">{display().error}</p>
      </Show>
    </section>
  );
}
