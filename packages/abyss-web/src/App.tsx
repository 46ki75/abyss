/// <reference types="vite/client" />
import { useHead } from "@solidjs/web";
import "./style.css";

export default function App() {
  useHead({ tag: "title", props: { children: "Abyss" } });

  return (
    <main>
      <h1>Abyss</h1>
      <h2>API health checks</h2>
      <a href="/api/node/health">
        Node.js <code>/api/node/health</code>
      </a>
      <a href="/api/rust/health">
        Rust <code>/api/rust/health</code>
      </a>
    </main>
  );
}
