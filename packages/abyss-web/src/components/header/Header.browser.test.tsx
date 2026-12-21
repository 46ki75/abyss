import { mdiHomeOutline } from "@mdi/js";
import { render, within } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { isCenterVisible } from "../../focus";
import { Header } from "./Header";

afterEach(() => {
  localStorage.removeItem("elmethis-theme");
  document.documentElement.style.removeProperty("color-scheme");
  document.documentElement.removeAttribute("data-theme");
});

const links = [
  ["Home", "/"],
  ["English phrases", "/english-phrase/"],
  ["Anki", "/anki/"],
] as const;

function renderHeader(current: (typeof links)[number][0]) {
  return render(() => (
    <div class="home">
      <Header current={current} />
    </div>
  ));
}

test.each(links)(
  "%s is the only current link in the header",
  (current, href) => {
    const banner = renderHeader(current).getByRole("banner");
    const nav = within(banner).getByRole("navigation", { name: "Main" });
    const active = within(nav).getByRole("link", { current: "page" });
    expect(active.getAttribute("href")).toBe(href);
    expect(active.getAttribute("aria-label")).toBe(current);
    expect(banner.textContent?.trim()).toBe("");
    if (current === "Home") {
      expect(active.querySelector("path")?.getAttribute("d")).toBe(
        mdiHomeOutline,
      );
    }
    expect(getComputedStyle(active).boxShadow).not.toBe("none");
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(links.map(([, path]) => path));
  },
);

test.each([
  [320, 100],
  [390, 100],
  [568, 100],
  [1024, 100],
  [320, 200],
])(
  "header icons and theme switch fit at %i px and %i percent text size",
  async (width, size) => {
    await page.viewport(width, 740);
    const root = document.documentElement;
    const previous = root.style.fontSize;
    try {
      root.style.fontSize = `${size}%`;
      const view = renderHeader("English phrases");
      const controls = links.map(([name]) => view.getByRole("link", { name }));
      const paths = new Set<string>();
      for (const link of controls) {
        const icon = link.querySelector('svg[aria-hidden="true"]')!;
        expect(icon.getBoundingClientRect().width).toBeGreaterThan(0);
        paths.add(icon.querySelector("path")!.getAttribute("d")!);
        expect(link.title).toBe(link.getAttribute("aria-label"));
        expect(link.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
        expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      }
      expect(paths.size).toBe(3);
      const toggle = view.getByRole("button", { name: /Switch to/ });
      for (const control of [...controls, toggle]) {
        expect(isCenterVisible(control)).toBe(true);
      }
      expect(root.scrollWidth).toBeLessThanOrEqual(width);
      const theme = toggle.getBoundingClientRect();
      for (const link of controls) {
        const rect = link.getBoundingClientRect();
        expect(rect.top).toBeLessThan(theme.bottom);
        expect(rect.right).toBeLessThanOrEqual(theme.left);
      }
      if (size === 100) {
        const middle = controls[1].getBoundingClientRect();
        expect(middle.left + middle.width / 2).toBeCloseTo(width / 2, 0);
      }
    } finally {
      root.style.fontSize = previous;
    }
  },
);

test("Space changes both surfaces and keeps focus on the replacement icon", async () => {
  const view = renderHeader("Home");
  const header = view.getByRole("banner");
  const home = header.parentElement!;
  const background = (element: HTMLElement) =>
    getComputedStyle(element).backgroundColor;
  const initialHeader = background(header);
  const initialHome = background(home);
  expect(initialHeader).not.toBe(initialHome);

  for (const [name] of links) {
    await userEvent.tab();
    await expect.element(page.getByRole("link", { name })).toHaveFocus();
  }
  await userEvent.tab();
  await expect
    .element(page.getByRole("button", { name: "Switch to dark theme" }))
    .toHaveFocus();
  await userEvent.keyboard("[Space]");
  await expect
    .element(page.getByRole("button", { name: "Switch to light theme" }))
    .toHaveFocus();
  expect(background(header)).not.toBe(initialHeader);
  expect(background(home)).not.toBe(initialHome);
  expect(background(header)).not.toBe(background(home));
});
