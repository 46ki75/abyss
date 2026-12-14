import { ElmToggleTheme } from "@elmethis/solid";
import styles from "./Header.module.css";

export function Header() {
  let toggle!: SVGSVGElement;

  return (
    <header class={styles.header}>
      <h1>Abyss</h1>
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
