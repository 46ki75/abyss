/// <reference types="vite/client" />
import { getRequestEvent, useHead } from "@solidjs/web";
import { onCleanup } from "solid-js";
import { Header } from "./components/header/Header";
import { BookmarkContainer } from "./containers/BookmarkContainer";
import "@elmethis/core/tokens.css";
import "./style.css";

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
  if (
    pathname === "/docs" ||
    pathname === "/docs/" ||
    pathname === "/docs/index.html"
  ) {
    return <ApiReference />;
  }

  useHead({ tag: "title", props: { children: "Abyss" } });

  return (
    <div class="home">
      <Header />
      <main class="home-content">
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
      </main>
    </div>
  );
}
