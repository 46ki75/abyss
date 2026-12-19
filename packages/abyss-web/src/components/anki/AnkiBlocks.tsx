import { ElmMdiIcon } from "@elmethis/solid";
import {
  type ComponentContext,
  type ComponentRegistry,
  Renderer,
  type Spec,
} from "@elmethis/solid-json-render";
import { elmethisBlockRegistry } from "@elmethis/solid-json-render/blocks";
import { mdiChevronRight, mdiPlus } from "@mdi/js";
import type { JSX } from "@solidjs/web";
import {
  type Accessor,
  createContext,
  createSignal,
  createUniqueId,
  Show,
  useContext,
} from "solid-js";
import styles from "./AnkiBlocks.module.css";

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function Toggle(ctx: ComponentContext) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(() => ctx.props.open === true);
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
        <div id={`${id}-summary`} class={styles.label}>
          {text(ctx.props.summary) ||
            (ctx.element.slots?.summary?.length
              ? ctx.slot("summary")
              : "Details")}
        </div>
      </div>
      <div id={`${id}-content`} class={styles.content} hidden={!open()}>
        {ctx.children}
      </div>
    </div>
  );
}

const Tabs = createContext<{
  id: string;
  selected: Accessor<string>;
  select: (value: string) => void;
}>();

function ContentTabs(ctx: ComponentContext) {
  const id = createUniqueId();
  const [selected, select] = createSignal(
    () => text(ctx.props.value) || text(ctx.props.defaultValue) || "0",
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
    next.focus();
  };

  return (
    <Show when={ctx.element.slots?.labels?.length}>
      <Tabs value={{ id, selected, select }}>
        <div class={styles.tabs}>
          <div
            class={styles.tablist}
            role="tablist"
            aria-label="Card content"
            onKeyDown={navigate}
          >
            {ctx.slot("labels")}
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
    id: () => `${tabs.id}-${encodeURIComponent(value())}`,
    selected: () => tabs.selected() === value(),
    select: () => tabs.select(value()),
  };
}

function ContentTabLabel(ctx: ComponentContext) {
  const tab = useTab(ctx);
  if (!tab) return null;
  return (
    <div class={styles.tab}>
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
      <div id={`${tab.id()}-label`} class={styles.label}>
        {text(ctx.props.text) ||
          (!ctx.element.children?.length && `Tab ${(ctx.index ?? 0) + 1}`)}
        {ctx.children}
      </div>
    </div>
  );
}

function ContentTab(ctx: ComponentContext) {
  const tab = useTab(ctx);
  if (!tab) return null;
  // aria-labelledby doesn't chain: reference the tab and its rich label directly.
  return (
    <div
      role="tabpanel"
      class={styles.panel}
      id={`${tab.id()}-panel`}
      aria-labelledby={`${tab.id()}-tab ${tab.id()}-label`}
      hidden={!tab.selected()}
      tabindex={0}
    >
      {text(ctx.props.text)}
      {ctx.children}
    </div>
  );
}

const registry: ComponentRegistry = {
  ...elmethisBlockRegistry,
  Toggle,
  ContentTabs,
  ContentTabLabel,
  ContentTab,
};

export function AnkiBlocks(props: { spec: Spec }) {
  return <Renderer registry={registry} spec={props.spec} />;
}
