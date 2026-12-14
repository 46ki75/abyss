import { fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, test } from "vitest";
import { bookmark } from "../../../tests/bookmark";
import { mapBookmark } from "../../containers/bookmark-model";
import { Bookmark } from "./Bookmark";

test("renders an emoji and keeps the edit link separate from the destination", () => {
  const item = mapBookmark({ ...bookmark, favicon: "⭐" });
  const view = render(() => <Bookmark item={item} />);
  const open = view.getByRole("link", { name: "Open SolidJS" });
  expect(open.getAttribute("href")).toBe(bookmark.url);
  expect(open.textContent).toContain("⭐");
  expect(
    view.getByRole("link", { name: "Edit SolidJS" }).getAttribute("href"),
  ).toBe(bookmark.notion_url);
});

test("unsafe destinations are not links and broken images fall back without a referrer", () => {
  const item = mapBookmark({
    ...bookmark,
    url: "javascript:alert(1)",
    notion_url: "data:text/html,hi",
    favicon: "https://example.test/icon.png",
  });
  const view = render(() => <Bookmark item={item} />);
  expect(view.queryByRole("link")).toBeNull();
  const image = view.getByAltText("");
  expect(image.getAttribute("referrerpolicy")).toBe("no-referrer");
  fireEvent.error(image);
  flush();
  expect(view.queryByAltText("")).toBeNull();
});
