import { ElmMdiIcon, ElmToggleTheme } from "@elmethis/solid";
import {
  mdiCardMultipleOutline,
  mdiCommentQuoteOutline,
  mdiHomeOutline,
} from "@mdi/js";
import { For } from "solid-js";
import styles from "./Header.module.css";

export const pages = [
  { label: "Home", href: "/", icon: mdiHomeOutline },
  {
    label: "English phrases",
    href: "/english-phrase/",
    icon: mdiCommentQuoteOutline,
  },
  { label: "Anki", href: "/anki/", icon: mdiCardMultipleOutline },
] as const;

export function Header(props: { current: (typeof pages)[number]["label"] }) {
  let toggle!: SVGSVGElement;

  return (
    <header class={styles.header}>
      <h1>Abyss</h1>
      <nav aria-label="Main">
        <For each={pages}>
          {(page) => (
            <a
              link
              href={page.href}
              aria-label={page.label}
              title={page.label}
              aria-current={props.current === page.label ? "page" : undefined}
            >
              <ElmMdiIcon path={page.icon} size="1.25rem" />
            </a>
          )}
        </For>
      </nav>
      <ElmToggleTheme
        size="2.5rem"
        ref={toggle}
        onKeyDown={(event) => {
          // ElmToggleTheme replaces the focused SVG when it switches icons.
          if (event.key === "Enter" || event.key === " ") {
            requestAnimationFrame(() => toggle.focus());
          }
        }}
      />
    </header>
  );
}
