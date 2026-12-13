import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";

// Lowering light-dark() to an OS media query makes text too dim on the dark home page.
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
