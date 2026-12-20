import { ElmButton, ElmMdiIcon } from "@elmethis/solid";
import type { Spec } from "@elmethis/solid-json-render";
import {
  mdiMessageAlertOutline,
  mdiMessageCheckOutline,
  mdiMessageQuestionOutline,
} from "@mdi/js";
import {
  createEffect,
  createSignal,
  For,
  onSettled,
  Show,
  untrack,
} from "solid-js";
import { hasKeyboardFocus } from "../../focus";
import { createPointerHold, createRepeatClickGuard } from "../../pointer";
import { AnkiBlocks } from "./AnkiBlocks";
import styles from "./AnkiReviewer.module.css";

const grades = [
  { rating: 0, label: "Forgetful", key: "q" },
  { rating: 1, label: "Incorrect", key: "w" },
  { rating: 2, label: "Almost", key: "e" },
  { rating: 3, label: "Lucky", key: "a" },
  { rating: 4, label: "Correct", key: "s" },
  { rating: 5, label: "Confident", key: "d" },
] as const;

export type Rating = (typeof grades)[number]["rating"];

function Section(props: { label: string; icon: string; spec: Spec }) {
  return (
    <section class={styles.section} aria-label={props.label}>
      <h3>
        <ElmMdiIcon path={props.icon} />
        {props.label}
      </h3>
      <div class={styles.content}>
        <AnkiBlocks spec={props.spec} />
      </div>
    </section>
  );
}

/** Mount a fresh reviewer for each loaded card, including content refreshes. */
export function AnkiReviewer(props: {
  blocks: { front: Spec; back: Spec; explanation: Spec };
  disabled?: boolean;
  /** Allow revealing a provisional question but never grade an incomplete queue. */
  gradingDisabled?: boolean;
  summary?: HTMLElement;
  dueWarning?: HTMLElement;
  /** Share across keyed reviewers so a second tap cannot reveal the next card. */
  isRepeatClick?: ReturnType<typeof createRepeatClickGuard>;
  onRate: (rating: Rating) => void;
}) {
  const [revealed, setRevealed] = createSignal(false);
  const held = createPointerHold();
  const repeated =
    untrack(() => props.isRepeatClick) ?? createRepeatClickGuard();
  let review!: HTMLDivElement;
  let answer!: HTMLDivElement;
  let dock!: HTMLDivElement;

  function reveal() {
    if (!props.disabled) setRevealed(true);
  }

  function shortcut(event: KeyboardEvent) {
    if (
      props.disabled ||
      held() ||
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      document.querySelector(
        'dialog[open], [aria-modal="true"]:not([hidden]):not([aria-hidden="true"])',
      ) ||
      (event.target instanceof Element &&
        !(revealed() && dock.contains(event.target)) &&
        event.target.closest(
          'a, button, input, textarea, select, summary, audio, video, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="textbox"], [role="slider"]',
        ))
    )
      return;

    if (!revealed()) {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      reveal();
      return;
    }
    // The answer receives focus on reveal. Single-letter commands must not
    // write a grade once the user has left the reviewer.
    if (props.gradingDisabled || !review.contains(document.activeElement))
      return;
    const grade = grades.find(({ key }) => key === event.key.toLowerCase());
    if (!grade) return;
    event.preventDefault();
    props.onRate(grade.rating);
  }

  // Capture before registry actions such as Copy to clipboard run on a
  // new card under a double tap. Always allow closing an open dialog.
  function guardReplacement(event: MouseEvent) {
    if (!(event.target instanceof Element) || dock.contains(event.target))
      return;
    const button = event.target.closest("button");
    if (!button || button.closest("dialog") || !repeated(event, button)) return;
    event.preventDefault();
    event.stopPropagation();
    if (button === document.activeElement)
      props.summary?.focus({ preventScroll: true });
  }

  function measure() {
    const { top, height } = dock.getBoundingClientRect();
    document.documentElement.style.setProperty(
      "--abyss-grade-height",
      `${height}px`,
    );
    // Mounting or rotating can put a focused toolbar control behind the dock.
    const focused = document.activeElement;
    if (hasKeyboardFocus(focused) && !dock.contains(focused)) {
      const rect = focused.getBoundingClientRect();
      if (rect.height <= top && rect.bottom > top)
        focused.scrollIntoView({ block: "nearest" });
    }
  }

  // Store document coordinates: scrolling away changes the viewport but
  // not the anchor. Late media can move it without resizing the dock.
  let anchor: { target: Element; top: number } | undefined;
  function rememberAnchor() {
    const target = document.activeElement;
    anchor =
      target &&
      review.contains(target) &&
      !dock.contains(target) &&
      (target === answer || hasKeyboardFocus(target))
        ? { target, top: target.getBoundingClientRect().top + window.scrollY }
        : undefined;
  }

  function reflow(entries: ResizeObserverEntry[]) {
    if (entries.some(({ target }) => target === dock)) measure();
    const before = anchor;
    rememberAnchor();
    if (
      !before ||
      !anchor ||
      before.target !== anchor.target ||
      before.top === anchor.top
    )
      return;
    const edge = dock.getBoundingClientRect().top;
    const oldTop = before.top - window.scrollY;
    if (oldTop < 0 || oldTop >= edge) return;
    const rect = anchor.target.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > edge)
      anchor.target.scrollIntoView({
        block: anchor.target === answer ? "start" : "nearest",
      });
  }

  function positionQuestion() {
    // On short screens the dock can cover the entire first question. Don't
    // move a keyboard user away from navigation while the card loads.
    const front = review.firstElementChild;
    const summary = props.summary;
    // The router focuses main on navigation, not an interactive control.
    const focused = document.activeElement;
    if (
      !front ||
      (hasKeyboardFocus(focused) &&
        focused !== summary &&
        focused !== review.closest("main"))
    )
      return;
    front.scrollIntoView({ block: "nearest" });
    // A wrapped loading message can make the whole summary too tall.
    // Prefer the summary, then just the warning, with room for the question.
    const top = front.getBoundingClientRect().top;
    const available = dock.getBoundingClientRect().top / 2;
    const context = [summary, props.dueWarning].find(
      (element) =>
        element?.isConnected &&
        top - element.getBoundingClientRect().top < available,
    );
    if (context && context.getBoundingClientRect().top < 0)
      context.scrollIntoView({ block: "nearest" });
  }

  onSettled(() => {
    measure();
    positionQuestion();
    // A Space scroll on a displaced preview can outlive scrollIntoView
    // and even its scrollend event. Correct once after motion settles,
    // but never override input directed at the new card.
    const initial = window.scrollY;
    let previous: number | undefined;
    const motion = new AbortController();
    function cancel() {
      cancelAnimationFrame(frame);
      motion.abort();
    }
    function settle() {
      if (window.scrollY !== previous) {
        previous = window.scrollY;
        frame = requestAnimationFrame(settle);
        return;
      }
      cancel();
      if (previous !== initial) positionQuestion();
    }
    let frame = requestAnimationFrame(settle);
    for (const type of [
      "keydown",
      "pointerdown",
      "wheel",
      "touchstart",
      "click",
    ])
      window.addEventListener(type, cancel, {
        capture: true,
        passive: true,
        signal: motion.signal,
      });
    const observer = new ResizeObserver(reflow);
    observer.observe(dock, { box: "border-box" });
    observer.observe(review);
    review.addEventListener("click", guardReplacement, true);
    document.addEventListener("keydown", shortcut);
    window.addEventListener("resize", measure);
    return () => {
      cancel();
      window.removeEventListener("resize", measure);
      document.removeEventListener("keydown", shortcut);
      review.removeEventListener("click", guardReplacement, true);
      observer.disconnect();
      document.documentElement.style.removeProperty("--abyss-grade-height");
    };
  });

  createEffect(revealed, (visible) => {
    if (!visible) return;
    // The new grade grid is taller. Make the answer readable before the
    // observer fires, without focusing a button that Enter could submit.
    measure();
    answer.focus({ preventScroll: true });
    answer.scrollIntoView({ block: "start" });
  });

  return (
    <div ref={review} class={styles.review} onFocusIn={rememberAnchor}>
      <Section
        label="Front"
        icon={mdiMessageQuestionOutline}
        spec={props.blocks.front}
      />
      <Show when={revealed()}>
        <div
          ref={answer}
          class={styles.answer}
          tabindex={-1}
          role="group"
          aria-label="Answer"
        >
          <Section
            label="Back"
            icon={mdiMessageAlertOutline}
            spec={props.blocks.back}
          />
          <Section
            label="Explanation"
            icon={mdiMessageCheckOutline}
            spec={props.blocks.explanation}
          />
        </div>
      </Show>
      <div
        ref={dock}
        class={styles.dock}
        role="group"
        aria-label="Review actions"
        onKeyDown={(event) => {
          if (
            (event.repeat ||
              props.disabled ||
              (revealed() && props.gradingDisabled)) &&
            (event.key === "Enter" || event.key === " ")
          )
            event.preventDefault();
        }}
      >
        <Show
          when={revealed()}
          fallback={
            <ElmButton
              type="button"
              block
              aria-keyshortcuts="Enter Space"
              aria-disabled={props.disabled ? "true" : undefined}
              onClick={(event) => {
                if (!props.disabled && !repeated(event)) reveal();
              }}
            >
              <kbd aria-hidden="true">Enter</kbd>Show answer
            </ElmButton>
          }
        >
          <div class={styles.grades}>
            <For each={grades}>
              {({ key, rating, label }) => (
                <ElmButton
                  type="button"
                  block
                  primary={rating >= 3}
                  class={rating >= 3 ? styles.primary : undefined}
                  data-anki-write=""
                  aria-keyshortcuts={key}
                  aria-disabled={
                    props.disabled || props.gradingDisabled ? "true" : undefined
                  }
                  onClick={(event) => {
                    if (props.disabled) return;
                    // A second click on Show answer can land on a grade. A
                    // disabled preview grade must not stay armed for Space.
                    if (
                      repeated(event) ||
                      (props.gradingDisabled && event.detail)
                    )
                      answer.focus({ preventScroll: true });
                    else if (!props.gradingDisabled) props.onRate(rating);
                  }}
                >
                  <kbd aria-hidden="true">{key.toUpperCase()}</kbd>
                  {label}
                </ElmButton>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  );
}
