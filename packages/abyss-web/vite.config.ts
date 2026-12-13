import solid from "@solidjs/vite-plugin";
import { prerender } from "prerender-crawler/vite";
import { defineConfig } from "vite";

export default defineConfig({
  environments: {
    client: { build: { license: { fileName: "licenses.txt" } } },
  },
  plugins: [
    solid({ start: true, ssr: true }),
    prerender({ mode: "static", crawlLinks: false, pages: ["/", "/docs"] }),
  ],
});
