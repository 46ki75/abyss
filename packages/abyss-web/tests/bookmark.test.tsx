// @vitest-environment happy-dom

import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import { BookmarkList } from "../src/components/bookmark/BookmarkList";
import { BookmarkContainer } from "../src/containers/BookmarkContainer";
import { mapBookmark } from "../src/containers/bookmark-model";
import { api } from "../src/openapi/client";
import type { components } from "../src/openapi/schema";

const example: components["schemas"]["BookmarkResponse"] = {
  id: "a",
  name: "SolidJS",
  url: "https://solidjs.com/",
  favicon: null,
  tag: { id: "dev", name: "Development", color: "#6987b8" },
  nsfw: false,
  favorite: true,
  notion_url: "https://www.notion.so/a",
};

function mount(...records: (typeof example)[]) {
  return renderView(() => (
    <BookmarkList bookmarks={records.map(mapBookmark)} />
  ));
}

function renderView(component: Parameters<typeof render>[0]) {
  const element = document.createElement("main");
  document.body.append(element);
  const dispose = render(component, element);
  return {
    element,
    [Symbol.dispose]: () => {
      dispose();
      element.remove();
    },
  };
}

afterEach(() => vi.restoreAllMocks());

test("refresh retains the last list on failure, hides error details, and can recover to an empty list", async () => {
  const responses = [
    Response.json([example]),
    Response.json({ error: "private failure" }, { status: 500 }),
    Response.json([]),
  ];
  const requests: Request[] = [];
  const stub = {
    onRequest({ request }: { request: Request }) {
      requests.push(request);
      const response = responses.shift();
      if (!response) throw new Error("Unexpected bookmark request");
      return response;
    },
  };
  api.use(stub);
  try {
    using view = renderView(BookmarkContainer);
    const { element } = view;
    const refresh = element.querySelector("button")!;
    expect(refresh.disabled).toBe(true);
    expect(element.textContent).toContain("Loading bookmarks");
    await vi.waitFor(() => expect(element.textContent).toContain("SolidJS"));
    refresh.click();
    await vi.waitFor(() =>
      expect(element.querySelector('[role="alert"]')).not.toBeNull(),
    );
    expect(element.textContent).not.toContain("private failure");
    expect(element.textContent).toContain("SolidJS");
    refresh.click();
    await vi.waitFor(() =>
      expect(element.textContent).toContain("No bookmarks"),
    );
    expect(element.textContent).not.toContain("SolidJS");
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(requests).toHaveLength(3);
    for (const request of requests) {
      expect(request.method).toBe("GET");
      expect(new URL(request.url).pathname).toBe("/api/rust/bookmark");
    }
  } finally {
    api.eject(stub);
  }
});

test("favorites also appear under their tags in source order", () => {
  using view = mount(
    example,
    { ...example, id: "b", name: "News", tag: null, favorite: false },
    { ...example, id: "c", name: "Vite" },
  );
  const { element } = view;
  expect([...element.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(
    ["Search", "Favorites", "Development", "Untagged"],
  );
  const links = (label: string) =>
    [
      ...element.querySelectorAll(
        `[aria-label="${label}"] a[aria-label^="Open "]`,
      ),
    ].map((a) => a.getAttribute("aria-label"));
  expect(links("Favorites")).toEqual(["Open SolidJS", "Open Vite"]);
  expect(links("Development")).toEqual(links("Favorites"));
  expect(links("Untagged")).toEqual(["Open News"]);
  expect(
    element.querySelector("a[aria-label='Edit SolidJS']")?.getAttribute("href"),
  ).toBe(example.notion_url);
});

test("each bookmark list labels its own search box", () => {
  using first = mount(example);
  using second = mount(example);
  for (const { element } of [first, second]) {
    const search = element.querySelector('input[type="search"]');
    expect(search).not.toBeNull();
    expect(element.querySelector("label")?.control).toBe(search);
  }
});

test("search shows five suggestions, matches names and URLs, and opens only the first match", () => {
  using view = mount(
    ...["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "SolidJS"].map(
      (name, i) => ({
        ...example,
        id: String(i),
        name,
        url: `https://${i === 5 ? "reactivity" : name}.test/`,
      }),
    ),
  );
  const search = view.element.querySelector("input")!;
  const results = view.element.querySelector('[aria-label="Search results"]')!;
  const enter = (isComposing = false) =>
    search.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        isComposing,
      }),
    );
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  function type(value: string) {
    search.value = value;
    search.dispatchEvent(new Event("input", { bubbles: true }));
    flush();
  }
  expect(results.querySelectorAll("a[aria-label^='Open ']")).toHaveLength(5);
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
  expect(open).toHaveBeenCalledWith(
    "https://reactivity.test/",
    "_blank",
    "noopener,noreferrer",
  );
  expect(search.value).toBe("");
});

test("handles missing fields, emoji and broken images without navigating to unsafe URLs", () => {
  using view = mount(
    { ...example, name: "", favicon: "⭐" },
    { ...example, id: "b", name: "", url: "", favicon: "globe" },
    {
      ...example,
      id: "c",
      url: "javascript:alert(1)",
      notion_url: "data:text/html,hi",
      favicon: "https://example.test/icon.png",
    },
  );
  const results = view.element.querySelector('[aria-label="Search results"]')!;
  expect(results.textContent).toContain(example.url);
  expect(results.textContent).toContain("⭐");
  expect(results.textContent).toContain("No Title");
  expect(results.querySelectorAll("a[aria-label^='Open ']")).toHaveLength(1);
  expect(results.querySelector("[href^='data:']")).toBeNull();
  expect(results.querySelectorAll("img")).toHaveLength(1);
  const image = results.querySelector("img")!;
  expect(image.getAttribute("referrerpolicy")).toBe("no-referrer");
  image.dispatchEvent(new Event("error"));
  flush();
  expect(results.querySelector("img")).toBeNull();
});
