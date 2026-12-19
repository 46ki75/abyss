import { ElmHeading, ElmMdiIcon } from "@elmethis/solid";
import { mdiRefresh } from "@mdi/js";
import { type ParentProps, Show } from "solid-js";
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
  return (
    <section aria-label={props.label} aria-busy={props.busy ? "true" : "false"}>
      <div class={styles.header}>
        <ElmHeading level={2}>{props.heading ?? props.label}</ElmHeading>
        <button
          type="button"
          aria-label={props.refreshLabel}
          title={props.refreshLabel}
          disabled={props.busy}
          onClick={() => props.onRefresh()}
        >
          <ElmMdiIcon path={mdiRefresh} />
        </button>
      </div>
      <Show when={props.error}>
        <p role="alert" class={styles.alert}>
          {props.error}
        </p>
      </Show>
      {props.children}
    </section>
  );
}
