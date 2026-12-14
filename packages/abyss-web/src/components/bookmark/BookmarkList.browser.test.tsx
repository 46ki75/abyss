import { render, within } from "@solidjs/testing-library";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { BookmarkList } from "./BookmarkList";
import { examples } from "./bookmark-examples";

test.each([
  { width: 320, rows: 2 },
  { width: 1024, rows: 1 },
])(
  "suggestions fit in $rows row(s) at $width px without overflow",
  async ({ width, rows }) => {
    await page.viewport(width, 720);
    const view = render(() => (
      <div class="home home-content">
        <BookmarkList bookmarks={examples} />
      </div>
    ));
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
