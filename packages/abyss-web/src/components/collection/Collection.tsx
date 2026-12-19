import { ElmHeading, ElmMdiIcon } from "@elmethis/solid";
import { mdiRefresh } from "@mdi/js";
import { createEffect, createSignal, type ParentProps, Show } from "solid-js";
import { isCenterVisible } from "../../focus";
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
  // Inserting or removing feedback between pointerdown and click moves the
  // control the user pressed. Release outside the section must also count.
  const [pressed, setPressed] = createSignal<number>();
  const [message] = createSignal<string | undefined>((previous) =>
    pressed() === undefined ? props.error : previous,
  );
  createEffect(pressed, (id) => {
    if (id === undefined) return;
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    let timer: number;
    function release(event: PointerEvent | FocusEvent) {
      if ("pointerId" in event && event.pointerId !== id) return;
      controller.abort();
      // Let the browser dispatch the click after pointerup.
      timer = window.setTimeout(() => setPressed(undefined));
    }
    window.addEventListener("pointerup", release, options);
    window.addEventListener("pointercancel", release, options);
    window.addEventListener("blur", release, { signal: controller.signal });
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });

  // Native disabled would drop keyboard focus during a retry.
  const [focused, setFocused] = createSignal(false);
  let refresh!: HTMLButtonElement;
  let alert!: HTMLParagraphElement;
  createEffect(
    () => focused() && !props.busy && message(),
    (error) => {
      // Pointer focus precedes click. Moving the pressed button cancels a retry.
      if (error && !refresh.matches(":active") && isCenterVisible(refresh))
        alert.scrollIntoView({ block: "nearest" });
    },
  );

  return (
    <section
      aria-label={props.label}
      aria-busy={props.busy ? "true" : "false"}
      onPointerDown={(event) => {
        if (props.busy && event.isPrimary && event.button === 0)
          setPressed(event.pointerId);
      }}
    >
      <div class={styles.header}>
        <ElmHeading level={2}>{props.heading ?? props.label}</ElmHeading>
        <button
          ref={refresh}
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
      <Show when={message()}>
        <p ref={alert} role="alert" class={styles.alert}>
          {message()}
        </p>
      </Show>
      {props.children}
    </section>
  );
}
