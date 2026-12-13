import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, validate } from "@scalar/openapi-parser";

async function check(document: Record<string, unknown>) {
  const result = await validate(document);
  if (!result.valid) {
    throw new Error(
      `Invalid OpenAPI document: ${JSON.stringify(result.errors)}`,
    );
  }
  assert(
    "openapi" in result.specification &&
      result.specification.openapi === "3.1.0",
    "Expected OpenAPI 3.1.0",
  );
  return result.specification;
}

export async function mergeOpenApi(
  node: Record<string, unknown>,
  rust: Record<string, unknown>,
) {
  // Validate separately so one API cannot accidentally satisfy the other's $refs.
  const inputs = await Promise.all([check(node), check(rust)]);
  const schemas = new Set<string>();
  for (const input of inputs) {
    assert(
      !input.servers?.length,
      "Service-wide servers would override the deployment origin",
    );
    assert(
      !input.security?.length,
      "Service-wide security would apply to both APIs",
    );
    // Scalar's join treats a boolean false schema as an unused name.
    for (const name of Object.keys(input.components?.schemas ?? {})) {
      assert(!schemas.has(name), `Duplicate OpenAPI schema: ${name}`);
      schemas.add(name);
    }
  }

  const result = await join(inputs);
  if (!result.ok) {
    throw new Error(`OpenAPI conflicts: ${JSON.stringify(result.conflicts)}`);
  }
  const { document } = result;
  document.info.title = "Abyss API";
  document.servers = [{ url: "/" }];
  await check(document);
  return document;
}

if (import.meta.main) {
  const root = new URL("../../../", import.meta.url);
  const node = new URL("packages/abyss-http-api-node/openapi.json", root);
  const rust = new URL("crates/abyss-http-api-rust/openapi.json", root);
  const document = await mergeOpenApi(
    JSON.parse(await readFile(node, "utf8")),
    JSON.parse(await readFile(rust, "utf8")),
  );
  const output = new URL("../public/", import.meta.url);
  await mkdir(output, { recursive: true });
  await writeFile(
    new URL("openapi.json", output),
    JSON.stringify(document, null, 2) + "\n",
  );
}
