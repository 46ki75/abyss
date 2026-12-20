import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { blocks, card } from "../tests/anki";
import { tapAt } from "../tests/pointer";
import App from "./App";
import { api } from "./openapi/client";

test.each([0, 24])(
  "a second tap on Anki with %ipx drift cannot create a card when cached content scrolls New under the link",
  async (drift) => {
    await page.viewport(375, 667);
    const url = location.href;
    const root = document.documentElement;
    const size = root.style.fontSize;
    using open = vi.spyOn(window, "open").mockReturnValue(null);
    const requests: string[] = [];
    const stub = {
      onRequest({ request }: { request: Request }) {
        requests.push(request.method);
        if (request.method !== "GET") return Response.json(card(2));
        const path = new URL(request.url).pathname;
        if (path.endsWith("/bookmark")) return Response.json([]);
        if (path.endsWith("/blocks"))
          return Response.json(blocks("First line\nSecond line"));
        return Response.json({ items: [card(1)], next_cursor: null });
      },
    };
    api.use(stub);
    try {
      history.replaceState(null, "", "/anki/");
      root.style.fontSize = "22px";
      const view = render(() => <App />);
      await view.findByRole("button", { name: "Show answer" });
      view.getByRole("link", { name: "Bookmarks" }).click();
      await view.findByText("No bookmarks yet.");
      const link = view.getByRole("link", { name: "Anki" });
      const x = 110;
      const y = 230;
      expect(link.contains(document.elementFromPoint(x, y))).toBe(true);
      const start = Date.now() / 1000;
      await tapAt(x, y, undefined, start);
      await view.findByRole("button", { name: "Show answer" });
      const create = view.getByRole("button", { name: "New" });
      expect(create.contains(document.elementFromPoint(x - drift, y))).toBe(
        true,
      );
      await tapAt(x - drift, y, undefined, start + 0.421);
      expect(requests).toEqual(["GET", "GET", "GET"]);
      expect(open).not.toHaveBeenCalled();
    } finally {
      api.eject(stub);
      root.style.fontSize = size;
      history.replaceState(null, "", url);
    }
  },
);
