import { ElmTextField } from "@elmethis/solid";
import { render, within } from "@solidjs/testing-library";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { BookmarkList } from "./BookmarkList";
import { examples } from "./bookmark-examples";

function renderList() {
  return render(() => (
    <div class="home home-content">
      <BookmarkList bookmarks={examples} />
    </div>
  ));
}

test("bookmark search uses ElmTextField's default typography and colors", () => {
  const search = renderList().getByRole("searchbox");
  const reference = render(() => (
    <ElmTextField label="Reference" placeholder="Search" />
  )).getByRole("textbox");

  function appearance(input: HTMLElement) {
    const { fontFamily, color, caretColor } = getComputedStyle(input);
    const placeholder = getComputedStyle(input, "::placeholder");
    return {
      fontFamily,
      color,
      caretColor,
      placeholder: [placeholder.color, placeholder.opacity],
    };
  }
  expect(appearance(search)).toEqual(appearance(reference));
});

test.each(["Escape", "Clear text"])(
  "%s clears the search and restores the initial suggestions",
  async (action) => {
    const view = renderList();
    const search = view.getByRole<HTMLInputElement>("searchbox");
    const results = view.getByRole("group", { name: "Search results" });
    expect(search.type).toBe("search");
    expect(view.queryByRole("button", { name: /password/i })).toBeNull();

    await userEvent.fill(search, "maps");
    expect(results.textContent).toContain("Maps");
    if (action === "Escape") {
      await userEvent.keyboard("{Escape}");
    } else {
      await userEvent.click(view.getByRole("button", { name: action }));
    }
    expect(search.value).toBe("");
    expect(results.textContent).toContain("Rust");
    expect(results.textContent).not.toContain("Maps");
  },
);

test.each([
  { width: 320, rows: 2 },
  { width: 1024, rows: 1 },
])(
  "suggestions fit in $rows row(s) at $width px without overflow",
  async ({ width, rows }) => {
    await page.viewport(width, 720);
    const view = renderList();
    const results = view.getByRole("group", { name: "Search results" });
    const links = within(results).getAllByRole("link", { name: /^Open / });
    const rowTops = new Set(
      links.map((link) => link.getBoundingClientRect().top),
    );
    expect(rowTops.size).toBe(rows);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth,
    );
  },
);
