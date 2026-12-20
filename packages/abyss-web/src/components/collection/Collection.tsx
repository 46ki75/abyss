import { ElmHeading, ElmMdiIcon } from "@elmethis/solid";
import { mdiRefresh } from "@mdi/js";
import { createEffect, createSignal, type ParentProps, Show } from "solid-js";
import { isCenterVisible } from "../../focus";
import { createPointerHold } from "../../pointer";
import styles from "./Collection.module.css";

export function Collection(
  props: ParentProps<{
    label: string;
    heading?: string;
    refreshLabel: string;
    busy: boolean;
    error?: string;
    onRefresh: (event: MouseEvent) => void;
  }>,
) {
  // Inserting or removing feedback would move the control being pressed.
  const held = createPointerHold();
  const [message] = createSignal<string | undefined>((previous) =>
    held() ? previous : props.error,
  );

  // Enabling Refresh under a held pointer can start a second request on
  // release, before the first result has been displayed.
  const [disabled] = createSignal<boolean>(
    (previous) => props.busy || (previous === true && !!held()),
  );
  // Native disabled would drop keyboard focus during a retry.
  const [focused, setFocused] = createSignal(false);
  let refresh!: HTMLButtonElement;
  let alert!: HTMLParagraphElement;
  createEffect(
    () => focused() && !props.busy && !held() && message(),
    (error) => {
      if (error && isCenterVisible(refresh))
        alert.scrollIntoView({ block: "nearest" });
    },
  );

  return (
    <section aria-label={props.label} aria-busy={props.busy ? "true" : "false"}>
      <div class={styles.header}>
        <ElmHeading level={2}>{props.heading ?? props.label}</ElmHeading>
        <button
          ref={refresh}
          type="button"
          aria-label={props.refreshLabel}
          title={props.refreshLabel}
          disabled={disabled() && !focused()}
          aria-disabled={disabled() ? "true" : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (
              (event.key === "Enter" || event.key === " ") &&
              (disabled() || event.repeat)
            )
              event.preventDefault();
          }}
          onClick={(event) => {
            if (!disabled()) props.onRefresh(event);
          }}
        >
          <ElmMdiIcon path={mdiRefresh} />
        </button>
      </div>
      <Show when={message()}>
        <p ref={alert} role="alert" class={styles.alert}>
          {message()}
        </p>
      </Show>
      {props.children}
    </section>
  );
}
