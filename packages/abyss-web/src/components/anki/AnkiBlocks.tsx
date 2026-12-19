import { ElmMdiIcon } from "@elmethis/solid";
import {
  type ComponentContext,
  type ComponentRegistry,
  Renderer,
  type Spec,
} from "@elmethis/solid-json-render";
import { elmethisBlockRegistry } from "@elmethis/solid-json-render/blocks";
import {
  mdiChevronRight,
  mdiDownload,
  mdiFileOutline,
  mdiOpenInNew,
  mdiPlus,
} from "@mdi/js";
import { type JSX, Portal } from "@solidjs/web";
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  onSettled,
  Show,
  useContext,
} from "solid-js";
import { parseWebUrl } from "../../web-url";
import styles from "./AnkiBlocks.module.css";

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

// Registry overrides bypass the catalog's URL validation. Resolve relative
// references before checking the scheme and rejecting embedded credentials.
function mediaUrl(value: unknown) {
  const src = text(value).trim();
  if (!src) return;
  const url = parseWebUrl(src, true, globalThis.document?.baseURI);
  if (url && !url.username && !url.password) return url;
}

function FileBlock(ctx: ComponentContext) {
  return (
    <Show when={mediaUrl(ctx.props.src)} keyed>
      {(url) => {
        const local = url.origin === globalThis.location?.origin;
        const name = () =>
          text(ctx.props.name).trim() ||
          url.pathname.split("/").filter(Boolean).at(-1) ||
          "File";
        return (
          <a
            class={styles.file}
            href={url.href}
            title={text(ctx.props.title) || name()}
            download={local ? name() : undefined}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ElmMdiIcon path={mdiFileOutline} size="1.25rem" />
            <span>{name()}</span>
            <Show when={text(ctx.props.filesize).trim()}>
              {(size) => <small>{size()}</small>}
            </Show>
            <ElmMdiIcon
              path={local ? mdiDownload : mdiOpenInNew}
              size="1.25rem"
            />
          </a>
        );
      }}
    </Show>
  );
}

function dimension(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
    return value;
}

function BlockImage(ctx: ComponentContext) {
  let dialog!: HTMLDialogElement;
  const caption = () => text(ctx.props.caption);
  const label = () => text(ctx.props.alt).trim() || caption().trim() || "Image";
  const attributes = () => ({
    alt: typeof ctx.props.alt === "string" ? ctx.props.alt : label(),
    width: dimension(ctx.props.width),
    height: dimension(ctx.props.height),
    referrerpolicy: "no-referrer" as const,
  });
  return (
    <Show when={mediaUrl(ctx.props.src)} keyed>
      {(url) => (
        <>
          <figure class={styles.figure}>
            <button
              type="button"
              aria-label={`Zoom image: ${label()}`}
              aria-haspopup="dialog"
              onClick={(event) => {
                // A pointer click doesn't focus buttons in every browser.
                // Give the dialog a consistent focus target to restore.
                event.currentTarget.focus({ preventScroll: true });
                dialog.showModal();
              }}
            >
              <img {...attributes()} src={url.href} />
            </button>
            <Show when={caption()}>
              {(value) => <figcaption>{value()}</figcaption>}
            </Show>
          </figure>
          <dialog
            ref={dialog}
            class={styles.zoom}
            aria-label={label()}
            onClick={() => dialog.close()}
          >
            <div tabindex={-1} autofocus>
              <img {...attributes()} loading="lazy" src={url.href} />
            </div>
            <button type="button">Close</button>
          </dialog>
        </>
      )}
    </Show>
  );
}

// Keep native keyboard scrolling available only while content overflows,
// including after font loading, resizing, or opening a hidden panel.
function createPanStop(
  viewport: () => HTMLElement | null,
  contents: () => NodeListOf<Element>,
) {
  const [pan, setPan] = createSignal(false);
  onSettled(() => {
    const frame = viewport();
    if (!frame) return;
    const items = Array.from(contents());
    if (!items.length) return;
    const measure = () =>
      setPan(items.some((item) => item.clientWidth > frame.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    for (const item of items) observer.observe(item);
    return () => observer.disconnect();
  });
  return pan;
}

function Equation(ctx: ComponentContext) {
  let frame!: HTMLDivElement;
  const pan = createPanStop(
    () => frame,
    () => frame.querySelectorAll("math"),
  );
  return (
    <div ref={frame} class={styles.equation} tabindex={pan() ? 0 : undefined}>
      <elmethisBlockRegistry.Katex {...ctx} />
    </div>
  );
}

function createLazyMount(
  visible: Accessor<boolean>,
  container: () => HTMLElement,
) {
  createEffect(visible, (shown, wasShown) => {
    if (shown || !wasShown) return;
    for (const media of container().querySelectorAll<HTMLMediaElement>(
      "audio, video",
    )) {
      if (!media.paused) media.pause();
    }
  });
  return createMemo<boolean>((mounted) => mounted || visible());
}

function RichLabel(props: {
  id: string;
  fallback: string;
  children: JSX.Element;
}) {
  let label!: HTMLDivElement;
  const [empty, setEmpty] = createSignal(false);
  // A summary can render an empty heading, or just an icon named by its alt text.
  onSettled(() => {
    if (label.textContent?.trim()) return;
    for (const image of label.querySelectorAll("img")) {
      if (image.alt.trim()) return;
    }
    setEmpty(true);
  });
  return (
    <div ref={label} id={props.id} class={styles.label}>
      {empty() ? props.fallback : props.children}
    </div>
  );
}

function Toggle(ctx: ComponentContext) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(() => ctx.props.open === true);
  let content!: HTMLDivElement;
  const mounted = createLazyMount(open, () => content);
  return (
    <div>
      <div class={styles.summary}>
        <button
          type="button"
          aria-labelledby={`${id}-summary`}
          aria-expanded={open() ? "true" : "false"}
          aria-controls={`${id}-content`}
          onClick={() => setOpen((previous) => !previous)}
        >
          <ElmMdiIcon path={mdiChevronRight} size="1rem" />
          <ElmMdiIcon path={mdiPlus} size="1rem" />
        </button>
        <RichLabel id={`${id}-summary`} fallback="Details">
          {text(ctx.props.summary).trim() || ctx.slot("summary")}
        </RichLabel>
      </div>
      <div
        ref={content}
        id={`${id}-content`}
        class={styles.content}
        hidden={!open()}
      >
        <Show when={mounted()}>{ctx.children}</Show>
      </div>
    </div>
  );
}

const Tabs = createContext<{
  id: string;
  labels: () => HTMLDivElement;
  selected: Accessor<string>;
  select: (value: string) => void;
}>();

function ContentTabs(ctx: ComponentContext) {
  const id = createUniqueId();
  const labelCount = () => ctx.element.slots?.labels?.length;
  let labels!: HTMLDivElement;
  const [selected, select] = createSignal(
    () => text(ctx.props.value) || text(ctx.props.defaultValue) || "0",
  );

  // Tabs consume arrow keys. Make the bar independently focusable for
  // native keyboard scrolling only when an equation won't fit.
  const pan = createPanStop(
    () => labels?.parentElement,
    () => labels.querySelectorAll(":scope > :has(math)"),
  );

  const navigate: JSX.EventHandler<HTMLDivElement, KeyboardEvent> = (event) => {
    if (
      !(event.target instanceof HTMLButtonElement) ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const index = tabs.indexOf(event.target);
    let next: HTMLButtonElement;
    switch (event.key) {
      case "ArrowRight":
        next = tabs[(index + 1) % tabs.length];
        break;
      case "ArrowLeft":
        next = tabs[(index + tabs.length - 1) % tabs.length];
        break;
      case "Home":
        next = tabs[0];
        break;
      case "End":
        next = tabs[tabs.length - 1];
        break;
      default:
        return;
    }
    event.preventDefault();
    select(next.value);
    // Native focus can leave a partially visible label clipped.
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  return (
    <Show when={labelCount()}>
      <Tabs value={{ id, selected, select, labels: () => labels }}>
        <div class={styles.tabs}>
          <div
            class={styles.tabBar}
            style={{ "--tab-count": labelCount() }}
            tabindex={pan() ? 0 : undefined}
            role={pan() ? "group" : undefined}
            aria-label={pan() ? "Tab labels" : undefined}
          >
            <div
              class={styles.tablist}
              role="tablist"
              aria-label="Card content"
              onKeyDown={navigate}
            >
              {ctx.slot("labels")}
            </div>
            <div ref={labels} class={styles.tabLabels} />
          </div>
          {ctx.children}
        </div>
      </Tabs>
    </Show>
  );
}

function useTab(ctx: ComponentContext) {
  const tabs = useContext(Tabs);
  if (!tabs) return;
  const value = () => text(ctx.props.value);
  return {
    value,
    labels: tabs.labels,
    id: () => `${tabs.id}-${encodeURIComponent(value())}`,
    selected: () => tabs.selected() === value(),
    select: () => tabs.select(value()),
  };
}

function ContentTabLabel(ctx: ComponentContext) {
  const tab = useTab(ctx);
  if (!tab) return null;
  return (
    <>
      <button
        type="button"
        role="tab"
        id={`${tab.id()}-tab`}
        value={tab.value()}
        aria-labelledby={`${tab.id()}-label`}
        aria-controls={`${tab.id()}-panel`}
        aria-selected={tab.selected() ? "true" : "false"}
        tabindex={tab.selected() ? 0 : -1}
        onClick={tab.select}
      />
      <Portal mount={tab.labels()}>
        <RichLabel
          id={`${tab.id()}-label`}
          fallback={`Tab ${(ctx.index ?? 0) + 1}`}
        >
          {text(ctx.props.text)}
          {ctx.children}
        </RichLabel>
      </Portal>
    </>
  );
}

function ContentTab(ctx: ComponentContext) {
  const tab = useTab(ctx);
  if (!tab) return null;
  let panel!: HTMLDivElement;
  const mounted = createLazyMount(tab.selected, () => panel);
  // aria-labelledby doesn't chain: reference the tab and its rich label directly.
  return (
    <div
      ref={panel}
      role="tabpanel"
      class={styles.panel}
      id={`${tab.id()}-panel`}
      aria-labelledby={`${tab.id()}-tab ${tab.id()}-label`}
      hidden={!tab.selected()}
      tabindex={0}
    >
      <Show when={mounted()}>
        {text(ctx.props.text)}
        {ctx.children}
      </Show>
    </div>
  );
}

const registry: ComponentRegistry = {
  ...elmethisBlockRegistry,
  ColumnList: (ctx) => <div class={styles.columns}>{ctx.children}</div>,
  NotionCallout: (ctx) => (
    <div class={styles.callout}>
      <elmethisBlockRegistry.NotionCallout {...ctx} />
    </div>
  ),
  File: FileBlock,
  Katex: Equation,
  BlockImage,
  Toggle,
  ContentTabs,
  ContentTabLabel,
  ContentTab,
};

export function AnkiBlocks(props: { spec: Spec }) {
  return <Renderer registry={registry} spec={props.spec} />;
}
