import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const repoRoot = resolve(import.meta.dirname, "../..");

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["server/**/*.ts"],
      reportsDirectory: resolve(repoRoot, "coverage/node"),
      reporter: [
        "text",
        ["html", { subdir: "html" }],
        ["lcovonly", { projectRoot: repoRoot }],
      ],
    },
  },
});
