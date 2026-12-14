import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";

// Lowering light-dark() to an OS media query bypasses the theme switcher.
const output = process.argv[2];
const styles = globSync(`${output}/assets/*.css`);
assert(
  styles.some((file) =>
    /--elmethis-color-neutral\s*:\s*light-dark\(/.test(
      readFileSync(file, "utf8"),
    ),
  ),
  `Missing native light-dark() Elmethis text color in ${output}`,
);
