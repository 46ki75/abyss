import { fireEvent, render, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, test, vi } from "vitest";
import { bookmark } from "../../../tests/bookmark";
import { mapBookmark } from "../../containers/bookmark-model";
import { BookmarkList } from "./BookmarkList";

function renderList(...records: (typeof bookmark)[]) {
  return render(() => <BookmarkList bookmarks={records.map(mapBookmark)} />);
}

test("favorites also appear under their tags in source order", () => {
  const view = renderList(
    bookmark,
    { ...bookmark, id: "b", name: "News", tag: null, favorite: false },
    { ...bookmark, id: "c", name: "Vite" },
  );
  expect(
    view.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
  ).toEqual(["Search", "Favorites", "Development", "Untagged"]);
  const links = (name: string) =>
    within(view.getByRole("region", { name }))
      .getAllByRole("link", { name: /^Open / })
      .map((link) => link.getAttribute("aria-label"));
  expect(links("Favorites")).toEqual(["Open SolidJS", "Open Vite"]);
  expect(links("Development")).toEqual(links("Favorites"));
  expect(links("Untagged")).toEqual(["Open News"]);
});

test("each bookmark list labels its own search box", () => {
  const first = renderList(bookmark);
  const second = renderList(bookmark);
  for (const view of [first, second]) {
    const label = view.getByText<HTMLLabelElement>("Search", {
      selector: "label",
    });
    expect(label.control).toBe(view.getByRole("searchbox"));
  }
});

test("search shows five suggestions, matches names and URLs, and opens only the first match", () => {
  const view = renderList(
    ...["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "SolidJS"].map(
      (name, i) => ({
        ...bookmark,
        id: String(i),
        name,
        url: `https://${i === 5 ? "reactivity" : name}.test/`,
      }),
    ),
  );
  const search = view.getByRole<HTMLInputElement>("searchbox", {
    name: "Search",
  });
  const results = view.getByRole("group", { name: "Search results" });
  const enter = (isComposing = false) =>
    fireEvent.keyDown(search, { key: "Enter", isComposing });
  using open = vi.spyOn(window, "open").mockReturnValue(null);
  function type(value: string) {
    fireEvent.input(search, { target: { value } });
    flush();
  }
  expect(within(results).getAllByRole("link", { name: /^Open / })).toHaveLength(
    5,
  );
  expect(results.textContent).not.toContain("SolidJS");
  type("  solidjs  ");
  expect(results.textContent).toContain("SolidJS");
  enter(true);
  expect(open).not.toHaveBeenCalled();
  type("zzzzzz");
  expect(results.textContent).toContain("No matches");
  enter();
  expect(open).not.toHaveBeenCalled();
  type("reactivity");
  enter();
  flush();
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith(
    "https://reactivity.test/",
    "_blank",
    "noopener,noreferrer",
  );
  expect(search.value).toBe("");
});
