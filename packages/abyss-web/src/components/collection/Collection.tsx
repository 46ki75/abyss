import { ElmHeading, ElmMdiIcon } from "@elmethis/solid";
import { mdiRefresh } from "@mdi/js";
import { createEffect, createSignal, type ParentProps, Show } from "solid-js";
import styles from "./Collection.module.css";

export function Collection(
  props: ParentProps<{
    label: string;
    heading?: string;
    refreshLabel: string;
    busy: boolean;
    error?: string;
    onRefresh: () => void;
  }>,
) {
  // Native disabled would drop keyboard focus during a retry.
  const [focused, setFocused] = createSignal(false);
  let alert!: HTMLParagraphElement;
  createEffect(
    () => props.error,
    (error) => {
      if (error && focused()) alert.scrollIntoView({ block: "nearest" });
    },
  );

  return (
    <section aria-label={props.label} aria-busy={props.busy ? "true" : "false"}>
      <div class={styles.header}>
        <ElmHeading level={2}>{props.heading ?? props.label}</ElmHeading>
        <button
          type="button"
          aria-label={props.refreshLabel}
          title={props.refreshLabel}
          disabled={props.busy && !focused()}
          aria-disabled={props.busy ? "true" : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onClick={() => {
            if (!props.busy) props.onRefresh();
          }}
        >
          <ElmMdiIcon path={mdiRefresh} />
        </button>
      </div>
      <Show when={props.error}>
        <p ref={alert} role="alert" class={styles.alert}>
          {props.error}
        </p>
      </Show>
      {props.children}
    </section>
  );
}
