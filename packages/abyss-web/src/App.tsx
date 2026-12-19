/// <reference types="vite/client" />
import { clientOnly, getRequestEvent, useHead } from "@solidjs/web";
import { onCleanup } from "solid-js";
import { Header } from "./components/header/Header";
import { BookmarkContainer } from "./containers/BookmarkContainer";
import { createPointerHold, PointerHold } from "./pointer";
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

export default function App() {
  const { pathname } = new URL(getRequestEvent()?.request.url ?? location.href);
  const path = pathname.replace(/\/(?:index\.html)?$/, "");
  if (path === "/docs") return <ApiReference />;

  // Navigation can be pressed before the practice bundle finishes loading.
  const held = createPointerHold();
  const practice = path === "/english-phrase";
  const anki = path === "/anki";
  const title = practice ? "English phrases" : anki ? "Anki" : undefined;
  // Embedded audio and video have no per-element referrer policy.
  if (anki)
    useHead({
      tag: "meta",
      props: { name: "referrer", content: "no-referrer" },
    });
  useHead({
    tag: "title",
    props: { children: title ? `${title} | Abyss` : "Abyss" },
  });

  return (
    <div class="home">
      <Header />
      <main class="home-content">
        <nav class="page-links" aria-label="Main">
          <a href="/" aria-current={title ? undefined : "page"}>
            Bookmarks
          </a>
          <a
            href="/english-phrase/"
            aria-current={practice ? "page" : undefined}
          >
            English phrases
          </a>
          <a href="/anki/" aria-current={anki ? "page" : undefined}>
            Anki
          </a>
        </nav>
        <PointerHold value={held}>
          {practice ? (
            <EnglishPhrasePage
              fallback={<p role="status">Loading English phrases…</p>}
            />
          ) : anki ? (
            <AnkiPage fallback={<p role="status">Loading Anki…</p>} />
          ) : (
            <Home />
          )}
        </PointerHold>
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
