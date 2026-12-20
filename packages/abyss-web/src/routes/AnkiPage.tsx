import { ElmButton, ElmMdiIcon } from "@elmethis/solid";
import {
  mdiBookEdit,
  mdiFlag,
  mdiFlagOutline,
  mdiPlus,
  mdiRefresh,
} from "@mdi/js";
import { createEffect, onSettled, Show } from "solid-js";
import { AnkiReviewer } from "../components/anki/AnkiReviewer";
import { Collection } from "../components/collection/Collection";
import { createAnkiReview } from "../containers/anki-review";
import { hasKeyboardFocus, isCenterVisible } from "../focus";
import { createRepeatClickGuard } from "../pointer";
import { webUrl } from "../web-url";
import styles from "./AnkiPage.module.css";

const failures = {
  create: "Could not confirm card creation.",
  flag: "Could not confirm the review flag.",
  grade: "Could not confirm the grade.",
};

function controlLabel(element: HTMLElement) {
  // Tab and disclosure buttons are named by adjacent rich content. The
  // generated IDs change on refresh, so compare the labels, not their IDs.
  const id = element.getAttribute("aria-labelledby");
  return id
    ? document.getElementById(id)?.textContent
    : (element.getAttribute("aria-label") ?? element.textContent);
}

export function AnkiPage() {
  const {
    view,
    held,
    busy,
    current,
    due,
    refreshQueue,
    refreshCard,
    create,
    toggle,
    grade,
  } = createAnkiReview();
  const locked = () => busy() || !!view().uncertain;
  const preview = () => view().pending === "preview";
  const repeated = createRepeatClickGuard();
  let page!: HTMLDivElement;
  let tools!: HTMLDivElement;
  let confirmation!: HTMLParagraphElement;
  let cardError!: HTMLParagraphElement;
  let position!: HTMLDivElement;
  let future: HTMLSpanElement | undefined;
  let warning!: HTMLParagraphElement;

  function writeFromButton(event: MouseEvent, write: () => void) {
    // A mouse click leaves the button armed for Enter after scrolling away.
    // Move pointer focus off the write control, but keep native keyboard use.
    if (event.detail && event.currentTarget === document.activeElement) {
      position.focus({ preventScroll: true });
    }
    if (!locked() && !repeated(event)) write();
  }

  let pointerRefresh: Element | null = null;
  function clearRefreshFocus() {
    pointerRefresh = null;
  }
  function refreshFromButton(event: MouseEvent, refresh: () => void) {
    if (busy()) return;
    const focused = document.activeElement;
    // A second tap through a dismissed dialog must not clear an uncertain
    // write. Still allow intentional retries on the same refresh button.
    if (
      event.currentTarget instanceof Element &&
      repeated(event, event.currentTarget)
    ) {
      if (event.currentTarget === focused)
        position?.focus({ preventScroll: true });
      return;
    }
    pointerRefresh =
      event.detail && event.currentTarget === focused ? focused : null;
    pointerRefresh?.addEventListener("blur", clearRefreshFocus, { once: true });
    refresh();
  }

  // Leave focus on Refresh for retries and keyboard users. A successful
  // pointer refresh can scroll the button out of sight behind a long card.
  createEffect(
    () => view().blocks,
    (blocks, previous) => {
      if (
        blocks &&
        blocks !== previous &&
        pointerRefresh &&
        pointerRefresh === document.activeElement
      ) {
        position.focus({ preventScroll: true });
      }
    },
  );

  // Only restore controls displaced by feedback, not by deliberate scrolling.
  let visibleFocus: Element | undefined;
  function rememberFocus() {
    const focused = document.activeElement;
    visibleFocus =
      hasKeyboardFocus(focused) &&
      page?.contains(focused) &&
      isCenterVisible(focused)
        ? focused
        : undefined;
  }

  // A touch can start on prerendered navigation before we can observe it.
  // Require a matching press for pointer clicks in the card and toolbar;
  // media reflow can also redirect a card press to an outside link.
  function guardRedirectedTap(event: MouseEvent) {
    if (
      !event.detail ||
      !page?.isConnected ||
      !(event.target instanceof Element)
    )
      return;
    const control = event.target.closest("button, a[href]");
    if (!control) return;
    const pressed = held();
    if (
      !control.contains(pressed) &&
      (page.contains(pressed) || page.contains(control))
    ) {
      event.stopPropagation();
    } else if (!(control instanceof HTMLAnchorElement && repeated(event))) {
      return;
    }
    // A replacement link can be in the card, toolbar or main navigation.
    event.preventDefault();
    if (control === document.activeElement)
      position.focus({ preventScroll: true });
  }

  onSettled(() => {
    window.addEventListener("scroll", rememberFocus);
    window.addEventListener("click", guardRedirectedTap, true);
    return () => {
      window.removeEventListener("scroll", rememberFocus);
      window.removeEventListener("click", guardRedirectedTap, true);
    };
  });

  createEffect(view, (next, previous) => {
    if (previous?.pending !== "preview" || !page?.isConnected) return;
    const focused = document.activeElement;
    if (
      !focused ||
      !page.contains(focused) ||
      !(tools.contains(focused) || focused.matches("[data-anki-write]"))
    )
      return;
    if (next.blocks !== previous.blocks || !isCenterVisible(focused)) {
      position.focus({ preventScroll: true });
      return;
    }

    // Validation can finish halfway through a page or grade-dock scroll.
    // Guard only focus inherited from the preview, not a later deliberate Tab.
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const cancel = () => controller.abort();
    const check = (event: Event) => {
      if (isCenterVisible(focused)) return;
      if (
        event instanceof KeyboardEvent &&
        (event.key === "Enter" || event.key === " ")
      )
        event.preventDefault();
      position.focus({ preventScroll: true });
    };
    focused.addEventListener("blur", cancel, options);
    window.addEventListener("scroll", check, options);
    window.addEventListener("keydown", check, options);
    window.addEventListener("keyup", check, options);
    return cancel;
  });

  createEffect(view, (next, previous) => {
    if (!previous || !page?.isConnected) return;
    const focused = document.activeElement;
    const created = next.created && next.created !== previous.created;
    const failed =
      next.blockError &&
      (previous.blockError !== next.blockError ||
        previous.pending === "blocks");
    if (!created && !failed && next.queueError === previous.queueError) return;
    if (
      (created || failed) &&
      (focused === position ||
        tools.contains(focused) ||
        focused === document.body)
    ) {
      if (!isCenterVisible(tools)) return;
      (created ? confirmation : cardError).scrollIntoView({ block: "nearest" });
      if (focused === position) return;
    }
    if (focused && focused === visibleFocus && !isCenterVisible(focused)) {
      focused.scrollIntoView({ block: "nearest" });
    }
  });

  function restoreCardFocus(event: FocusEvent) {
    const previous = event.target;
    if (event.relatedTarget || !(previous instanceof HTMLElement)) return;
    const label = controlLabel(previous);
    // Refresh replaces the reviewer and resets disclosures. Restore only a
    // unique, still-visible equivalent; never follow a changed destination.
    queueMicrotask(() => {
      if (
        !page.isConnected ||
        previous.isConnected ||
        document.activeElement !== document.body
      )
        return;
      const matches = Array.from(
        page.querySelectorAll<HTMLElement>(
          ":scope section :is(a[href], button, summary, [role=tab])",
        ),
      ).filter(
        (element) =>
          element.tagName === previous.tagName &&
          element.getAttribute("href") === previous.getAttribute("href") &&
          element.getAttribute("role") === previous.getAttribute("role") &&
          !!label &&
          controlLabel(element) === label &&
          element.getClientRects().length > 0,
      );
      const target = matches.length === 1 ? matches[0] : position;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest" });
    });
  }

  // A grade may have been sent from the end of a long explanation. Bring
  // the result into view unless the user has already moved to navigation.
  function showResult(target: HTMLElement, block: ScrollLogicalPosition) {
    const focused = document.activeElement;
    if (focused !== document.body && !page.contains(focused)) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block });
  }

  createEffect(
    () => view().index,
    (index, previous) => {
      if (index && index !== previous) showResult(position, "start");
    },
  );
  createEffect(
    () => view().uncertain,
    (failed, previous) => {
      if (!failed || failed === previous) return;
      // The page is inert behind the image dialog. Let it restore focus
      // before moving to the warning, without scrolling behind the modal.
      const dialog = page.querySelector("dialog[open]");
      const reveal = () => showResult(warning, "nearest");
      if (!dialog) return reveal();
      dialog.addEventListener("close", reveal, { once: true });
      return () => dialog.removeEventListener("close", reveal);
    },
  );

  return (
    <Collection
      label="Anki"
      refreshLabel="Refresh Anki queue"
      busy={busy()}
      onRefresh={(event) => refreshFromButton(event, refreshQueue)}
      error={view().queueError}
    >
      <Show when={!view().cards && busy()}>
        <p role="status">Loading Anki…</p>
      </Show>
      <Show when={view().cards}>
        {(cards) => (
          <div
            ref={page}
            class={styles.page}
            onMouseDown={(event) => {
              // Dragging away skips click. Neither the pressed button nor a
              // previously focused control should be armed when loading ends.
              if (
                event.target.closest('button[aria-disabled="true"]') ||
                (event.target.closest("[data-anki-write]") && repeated(event))
              ) {
                event.preventDefault();
                // Toolbar presses also end grading shortcuts on a focused answer.
                if (
                  tools.contains(event.target) ||
                  document.activeElement?.matches("button, a[href]")
                )
                  position.focus({ preventScroll: true });
              }
            }}
            onFocusIn={rememberFocus}
            onFocusOut={restoreCardFocus}
          >
            <div
              ref={tools}
              class={styles.tools}
              onKeyDown={(event) => {
                if (
                  (event.repeat ||
                    event.target.closest('[aria-disabled="true"]')) &&
                  (event.key === "Enter" || event.key === " ")
                )
                  event.preventDefault();
              }}
            >
              <ElmButton
                type="button"
                data-anki-write=""
                onClick={(event) => writeFromButton(event, create)}
                aria-disabled={locked() ? "true" : undefined}
              >
                <ElmMdiIcon path={mdiPlus} />
                New
              </ElmButton>
              <Show when={current()}>
                {(card) => (
                  <>
                    <Show when={webUrl(card().url)} keyed>
                      {(url) => (
                        <a
                          href={url}
                          aria-label="Edit in Notion"
                          title="Edit in Notion"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ElmMdiIcon path={mdiBookEdit} />
                          Edit
                        </a>
                      )}
                    </Show>
                    <ElmButton
                      type="button"
                      aria-label="Toggle review required"
                      title="Toggle review required"
                      primary={card().is_review_required}
                      aria-pressed={
                        card().is_review_required ? "true" : "false"
                      }
                      aria-disabled={locked() ? "true" : undefined}
                      data-anki-write=""
                      onClick={(event) => writeFromButton(event, toggle)}
                    >
                      <ElmMdiIcon
                        path={
                          card().is_review_required ? mdiFlag : mdiFlagOutline
                        }
                      />
                    </ElmButton>
                    <ElmButton
                      type="button"
                      aria-label="Refresh card"
                      title="Refresh card"
                      aria-disabled={busy() ? "true" : undefined}
                      onClick={(event) => refreshFromButton(event, refreshCard)}
                    >
                      <ElmMdiIcon path={mdiRefresh} />
                    </ElmButton>
                  </>
                )}
              </Show>
            </div>
            <Show when={view().blockError}>
              <p ref={cardError} role="alert" class={styles.error}>
                {view().blockError}
              </p>
            </Show>
            <Show when={view().created}>
              {(created) => (
                <p ref={confirmation} role="status">
                  Card created.{" "}
                  <Show when={webUrl(created().url)} keyed>
                    {(url) => (
                      <a href={url} target="_blank" rel="noopener noreferrer">
                        Open new card in Notion
                      </a>
                    )}
                  </Show>
                </p>
              )}
            </Show>
            <Show when={view().uncertain}>
              {(failed) => (
                <p
                  ref={warning}
                  class={styles.error}
                  tabindex={-1}
                  role="alert"
                >
                  {failures[failed()]} Check Notion and refresh the queue before
                  submitting again.
                </p>
              )}
            </Show>
            <div
              ref={position}
              tabindex={-1}
              class={styles.summary}
              aria-live="polite"
            >
              <Show
                when={!preview()}
                fallback={
                  <span>
                    Loading full queue… Grading will be available when ready.
                  </span>
                }
              >
                <span>Due: {due()}</span>
                <span>Queue: {cards().length}</span>
              </Show>
              <Show when={current()}>
                {(card) => (
                  <span>
                    Card {view().index + 1}{" "}
                    <Show when={!card().is_due}>
                      <span ref={future} class={styles.future}>
                        Not due yet
                      </span>
                    </Show>
                  </span>
                )}
              </Show>
            </div>
            <Show
              when={current()}
              fallback={
                <p role="status">
                  {cards().length ? "Review complete." : "No Anki cards yet."}
                </p>
              }
            >
              <Show when={view().pending === "blocks" && !view().blocks}>
                <p role="status">Loading card…</p>
              </Show>
              <Show when={view().blocks} keyed>
                {(blocks) => (
                  <AnkiReviewer
                    blocks={blocks}
                    summary={position}
                    dueWarning={future}
                    disabled={!preview() && (locked() || !!view().blockError)}
                    gradingDisabled={preview()}
                    isRepeatClick={repeated}
                    onRate={grade}
                  />
                )}
              </Show>
            </Show>
          </div>
        )}
      </Show>
    </Collection>
  );
}
