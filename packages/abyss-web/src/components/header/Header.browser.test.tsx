import { render } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Header } from "./Header";

afterEach(() => {
  localStorage.removeItem("elmethis-theme");
  document.documentElement.style.removeProperty("color-scheme");
  document.documentElement.removeAttribute("data-theme");
});

test("Space changes both surfaces and keeps focus on the replacement icon", async () => {
  const view = render(() => (
    <div class="home">
      <Header />
    </div>
  ));
  const header = view.getByRole("banner");
  const home = header.parentElement!;
  const background = (element: HTMLElement) =>
    getComputedStyle(element).backgroundColor;
  const initialHeader = background(header);
  const initialHome = background(home);
  expect(initialHeader).not.toBe(initialHome);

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
