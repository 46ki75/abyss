import { render } from "@solidjs/testing-library";
import { expect, test } from "vitest";
import { bookmark } from "../../tests/bookmark";
import { api } from "../openapi/client";
import { CollectionQueries } from "../queries";
import { BookmarkContainer } from "./BookmarkContainer";

test("refresh retains the last list on failure, hides error details, and can recover to an empty list", async () => {
  const responses = [
    Response.json([bookmark]),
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
    const view = render(() => (
      <CollectionQueries>
        <BookmarkContainer />
      </CollectionQueries>
    ));
    const refresh = view.getByRole<HTMLButtonElement>("button", {
      name: "Refresh bookmarks",
    });
    expect(refresh.disabled).toBe(true);
    expect(view.getByRole("status").textContent).toContain("Loading bookmarks");
    await view.findByRole("searchbox");
    refresh.click();
    await view.findByRole("alert");
    expect(view.container.textContent).not.toContain("private failure");
    expect(view.container.textContent).toContain(bookmark.name);
    refresh.click();
    await view.findByText("No bookmarks yet.");
    expect(view.container.textContent).not.toContain(bookmark.name);
    expect(view.queryByRole("alert")).toBeNull();
    expect(requests).toHaveLength(3);
    for (const request of requests) {
      expect(request.method).toBe("GET");
      expect(new URL(request.url).pathname).toBe("/api/rust/bookmark");
    }
  } finally {
    api.eject(stub);
  }
});
