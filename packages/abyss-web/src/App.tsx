/// <reference types="vite/client" />
import { createRouter, useRouteMatches } from "@solidjs/router";
import { clientOnly, useHead } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  onCleanup,
  type ParentProps,
} from "solid-js";
import { Header, pages } from "./components/header/Header";
import { BookmarkContainer } from "./containers/BookmarkContainer";
import {
  createPointerHold,
  createRepeatClickGuard,
  PointerGuards,
} from "./pointer";
import { CollectionQueries } from "./queries";
import "@elmethis/core/tokens.css";
import "./style.css";

// Private records must never enter the prerenderer's query cache or HTML.
const AnkiPage = clientOnly(
  () =>
    import("./routes/AnkiPage").catch(() => ({
      AnkiPage: () => (
        <p role="alert">Could not load Anki. Reload to try again.</p>
      ),
    })),
  { lazy: true, export: "AnkiPage" },
);

const EnglishPhrasePage = clientOnly(
  () =>
    import("./routes/EnglishPhrasePage").catch(() => ({
      EnglishPhrasePage: () => (
        <p role="alert">Could not load English phrases. Reload to try again.</p>
      ),
    })),
  {
    lazy: true,
    export: "EnglishPhrasePage",
  },
);

function ApiReference() {
  useHead({ tag: "title", props: { children: "Abyss API" } });
  let destroy: (() => void) | undefined;
  onCleanup(() => destroy?.());

  async function load(element: HTMLDivElement) {
    try {
      const { mount } = await import("./reference");
      if (element.isConnected) destroy = mount(element).destroy;
    } catch {
      element.textContent =
        "Could not load the API reference. Reload to try again.";
    }
  }

  return <div ref={load}>Loading API reference…</div>;
}

const content = {
  Bookmarks: Home,
  "English phrases": () => (
    <EnglishPhrasePage
      fallback={<p role="status">Loading English phrases…</p>}
    />
  ),
  Anki: () => {
    // Embedded audio and video have no per-element referrer policy.
    useHead({
      tag: "meta",
      props: { name: "referrer", content: "no-referrer" },
    });
    return <AnkiPage fallback={<p role="status">Loading Anki…</p>} />;
  },
};

const Router = createRouter({
  // Only header links are app transitions. Leave API and Scalar links native.
  explicitLinks: true,
  transformUrl: (path) => path.replace(/\/index\.html$/, "/"),
  routes: [
    { path: "/docs", component: ApiReference },
    {
      component: Layout,
      children: pages.map(({ href, label }) => ({
        path: href,
        component: content[label],
      })),
    },
  ],
});

export default function App() {
  return <Router />;
}

function Layout(props: ParentProps) {
  const matches = useRouteMatches();
  const current = createMemo(() => {
    const path = matches().at(-1)?.route.originalPath;
    return pages.find((page) => page.href === path)?.label ?? "Bookmarks";
  });
  useHead(() => ({
    tag: "title",
    props: {
      children: current() === "Bookmarks" ? "Abyss" : `${current()} | Abyss`,
    },
  }));

  // A header tap can precede route setup or scroll a cached write control
  // under the next tap. Capture both gestures in the persistent layout.
  const guards = {
    held: createPointerHold(),
    repeated: createRepeatClickGuard(),
  };
  let main!: HTMLElement;
  // A cached page can put a link or button beneath the next press. A
  // canceled drag skips click but would still arm the new control for Enter.
  function guardReplacement(event: MouseEvent) {
    if (!(event.target instanceof Element)) return;
    const control = event.target.closest(
      event.type === "mousedown" ? "button, a[href]" : "a[href]",
    );
    if (!control || !guards.repeated(event, control)) return;
    event.preventDefault();
    if (document.activeElement?.matches("button, a[href]"))
      main.focus({ preventScroll: true });
  }

  // Enter should reveal an Anki answer, not reactivate the persistent link.
  createEffect(current, () => main.focus({ preventScroll: true }), {
    defer: true,
  });

  return (
    <div class="home">
      <Header current={current()} />
      <main
        class="home-content"
        ref={main}
        tabindex={-1}
        onMouseDown={guardReplacement}
        onClick={guardReplacement}
      >
        <CollectionQueries>
          <PointerGuards value={guards}>{props.children}</PointerGuards>
        </CollectionQueries>
      </main>
    </div>
  );
}

function Home() {
  return (
    <>
      <BookmarkContainer />
      <nav class="api-links" aria-label="API resources">
        <section>
          <h2>API health checks</h2>
          <a href="/api/node/health">
            Node.js <code>/api/node/health</code>
          </a>
          <a href="/api/rust/health">
            Rust <code>/api/rust/health</code>
          </a>
        </section>
        <section>
          <h2>API documentation</h2>
          <a href="/docs/">
            API reference <code>Scalar</code>
          </a>
          <a href="/openapi.json">
            OpenAPI specification <code>JSON</code>
          </a>
        </section>
      </nav>
    </>
  );
}
