# Contributing

Follow the [local setup](README.md#local-development) first. `mise run setup` installs locked dependencies and the Lefthook pre-commit hook. Before each commit, Lefthook checks formatting and runs Trivy on staged file contents.

- `mise run fmt` formats sources. Rust formatting covers the whole Cargo workspace.
- `mise run --silent license-check` checks dependency licenses with cargo-deny and Trivy. Keep the global allowlists in [deny.toml](deny.toml) and [trivy.yaml](trivy.yaml) aligned. Scope [pnpm exceptions](trivy-licenses.rego) to the reviewed package and license expression.
- `mise run --silent security-check` scans the repository for dependency vulnerabilities, misconfigurations, and secrets. The [Trivy workflow](.github/workflows/trivy.yml) runs it on pull requests and on demand. Findings fail the check. A second vulnerability scan includes test dependencies only for the [web E2E lockfile](jvm/abyss-e2e-web/gradle.lockfile).
- `mise run --silent test` runs web unit and DOM component tests, hermetic integration tests, and Rust doctests without a browser, dev server, or credentials.
- `mise run --silent test:integration:hermetic` runs the [Node.js](packages/abyss-http-api-node/tests/readyz.test.ts) and [Rust](crates/abyss-http-api-rust/tests/readyz.rs) health, readiness, and request logging tests, plus the Rust [bookmark](crates/abyss-http-api-rust/tests/bookmark.rs), [English phrase](crates/abyss-http-api-rust/tests/english_phrase.rs), and [Anki](crates/abyss-http-api-rust/src/anki/repository/notion/tests.rs) API and Notion repository tests. The HTTP tests use test-owned loopback servers and stub dependencies. Prefix the task name with `node:` or `rust:` to run one language's suites. The Node.js task also runs the site's [OpenAPI merge tests](packages/abyss-web/tests/openapi.test.ts).
- `mise run --silent check` runs hermetic tests, formatting, lint, license, and security checks, including GitHub Actions validation. It builds all three services and compiles the E2E tests without running them.
- `mise run --silent qa:smoke` tests routing against the running local Vercel server.

Keep the API prefixes in handlers: [Vercel service rewrites](https://vercel.com/docs/services/routing) preserve the original request path. Place Nitro handlers under `server/routes/api/` rather than a [top-level `api/` directory](https://nitro.build/deploy/providers/vercel#api-routes).

## Web components

Keep Vitest tests beside the code they exercise in `packages/abyss-web/src`. Both component suites use `render` from `@solidjs/testing-library` and [clean up after each test](packages/abyss-web/tests/setup.ts). Use synthetic data; no suite needs a running application, generated API files, or credentials.

| Command                                | File suffix         | What to test                                                                                                                                |
| -------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `mise run --silent web:test:unit`      | `.test.ts`          | Pure logic in Node.js, such as [bookmark mapping](packages/abyss-web/src/containers/bookmark-model.test.ts)                                 |
| `mise run --silent web:test:component` | `.test.tsx`         | Rendering and events in happy-dom, such as [search](packages/abyss-web/src/components/bookmark/BookmarkList.test.tsx)                       |
| `mise run --silent web:test:browser`   | `.browser.test.tsx` | Native behavior in Chromium, such as [keyboard focus and computed colors](packages/abyss-web/src/components/header/Header.browser.test.tsx) |

Run `mise run --silent web:test:browser:install` once and after Playwright updates. Vitest Browser Mode uses Playwright to mount individual components, not the deployed site. The [Tests workflow](.github/workflows/test.yml) runs it in a separate job; local `test` and `check` skip it. Use the [Kotlin E2E suite](#end-to-end-tests) for full-page journeys.

Run `mise run --silent storybook` and open <http://127.0.0.1:6006> to explore the [header and theme switcher](packages/abyss-web/src/components/header/Header.stories.ts), [bookmark stories](packages/abyss-web/src/components/bookmark/BookmarkList.stories.ts), controls, and accessibility checks. Use synthetic records in stories, not the container that calls the protected API. Neither Storybook task needs a running API, generated contracts, or Notion credentials.

Use Elmethis components and tokens as the visual reference. Compare rendered colors against the standalone component in both themes, as in the [Anki reviewer tests](packages/abyss-web/src/components/anki/AnkiReviewer.browser.test.tsx). Report contrast concerns separately and get design approval before changing the palette. Keep keyboard access, focus visibility, and other interaction checks independent of palette choices.

`mise run --silent storybook:build` writes the standalone catalog to `packages/abyss-web/storybook-static/`, outside the Vercel deployment. Storybook and the site share [Elmethis's Vite settings](packages/abyss-web/vite.shared.ts), but only the site runs the prerenderer.

## API contracts

After setup, generate OpenAPI 3.1.0 offline without a server or credentials. Git ignores all three documents. The [Node.js](packages/abyss-http-api-node/tests/openapi.test.ts), [Rust](crates/abyss-http-api-rust/tests/openapi.rs), and [merge](packages/abyss-web/tests/openapi.test.ts) contract tests run with `mise run --silent test`.

| Command                          | Output                                      |
| -------------------------------- | ------------------------------------------- |
| `mise run --silent node:openapi` | `packages/abyss-http-api-node/openapi.json` |
| `mise run --silent rust:openapi` | `crates/abyss-http-api-rust/openapi.json`   |
| `mise run --silent openapi`      | `packages/abyss-web/public/openapi.json`    |

`mise run dev`, `mise run --silent lint`, and `mise run --silent build` regenerate both specs, [join them with Scalar](packages/abyss-web/scripts/openapi.ts), and generate `packages/abyss-web/src/openapi/schema.d.ts` for the [typed client](packages/abyss-web/src/openapi/client.ts). Keep operation IDs and component names unique across services. After changing a contract during development, run `mise run --silent openapi` and refresh `/docs`. The web package pins TypeScript 5 for `openapi-typescript`'s compiler API; the root TypeScript 7 compiler checks the workspace.

Vite prerenders `/docs` and copies `/openapi.json` into `dist/client`. Scalar loads only on the reference page. Because Vercel builds services independently, the [web build](scripts/vercel-web.sh) provisions mise and rustup in a temporary directory and runs the same web task without relying on either backend's build output.

**Node.js:** Define [Zod schemas](packages/abyss-http-api-node/server/health/contract.ts) alongside the controller. Import their inferred types in handlers, validate HTTP responses in tests, and reference the schemas in the [OpenAPI generator](packages/abyss-http-api-node/scripts/openapi.ts). Generation fails if documented methods or paths differ from Nitro's file-based routes.

**Rust:** Define each operation on its controller with `#[utoipa::path]` and register it with `routes!` so Axum and OpenAPI use the same method and path. Derive `ToSchema` on response types. For `Option` fields that always serialize, use `#[schema(required = true)]` to distinguish a required nullable field from an optional one.

## API request logs

[Axum middleware](crates/abyss-http-api-rust/src/logging.rs) and [Nitro hooks](packages/abyss-http-api-node/server/logging.ts) log once when a response is ready. `duration_ms` excludes body transmission. Both APIs use human-readable output when stdout is a terminal and JSON Lines otherwise, including on Vercel. In JSON mode, 4xx responses log at `WARN`, 5xx at `ERROR`, and other responses at `INFO`. Only errors go to stderr.

Use the matched `http.route` template, never the raw URL. Omit it when no route matches. Keep credentials, headers, bodies, and internal error details out of log fields. For Anki queue failures, use the fixed `error.type` category and optional `upstream.status_code` to distinguish configuration, Notion, transport, decoding, and card validation failures. Never log cursors or card identifiers. The JSON uses [OpenTelemetry HTTP attribute names](https://opentelemetry.io/docs/specs/semconv/registry/attributes/http/); it is not an OTLP export.

## API coverage

Coverage is opt-in and uses hermetic tests, so no deployment is required. Run `mise run --silent coverage`, then open `coverage/html/index.html` for the combined [grcov](https://github.com/mozilla/grcov) report. Its totals can differ from LLVM's Rust summary because grcov counts individual LCOV line records.

To generate only one API's reports, run `mise run --silent rust:coverage` or `mise run --silent node:coverage`. These tasks do not refresh the combined report.

| API     | HTML report                     | LCOV report               |
| ------- | ------------------------------- | ------------------------- |
| Rust    | `coverage/rust/html/index.html` | `coverage/rust/lcov.info` |
| Node.js | `coverage/node/html/index.html` | `coverage/node/lcov.info` |

The [Tests workflow](.github/workflows/test.yml) collects coverage on pull requests and pushes to `main`. The run summary shows combined line coverage and links to the `coverage-html` artifact. Extract it and open `index.html` to browse the report.

## Test reports

`mise run --silent test` writes JUnit XML to `reports/<suite>.junit.xml` for `api-node`, `api-rust`, `web-unit`, `web-component`, and `web-integration`. Run `mise run --silent web:test:browser` for `web-browser`. The API coverage tasks also refresh their respective XML files without rerunning tests. Rust doctests and Preview E2E are not part of these reports.

The Tests workflow saves available JUnit reports even when tests fail. GitHub keeps the JUnit, LCOV, and HTML artifacts for one day. Separate jobs use GitHub OIDC to upload LCOV coverage and JUnit results to [Codecov](https://app.codecov.io/gh/46ki75/abyss), using each suite name as its flag. Fork and Dependabot pull requests skip Codecov uploads. [Project and patch coverage](codecov.yml) are informational; upload errors fail the upload job.

## End-to-end tests

Configure the [three Notion collections](README.md#notion-collections) with a nonproduction connection on the development or Preview server. Never give the test clients or GitHub Actions Notion credentials. Both suites are read-only against Notion. Seed the Anki test collection with at least one valid card for review and a second card to exercise cursor pagination. Without these services, use `mise run --silent qa:smoke` for local routing and readiness checks instead.

With `mise run dev` running, use a second terminal at the repository root:

```sh
mise run --silent qa:e2e:install  # Install headless Chromium once and after Playwright updates
mise run --silent qa:e2e          # Run both suites against http://127.0.0.1:3000
```

- `mise run --silent qa:e2e:api` checks [both readiness endpoints](crates/abyss-e2e-api/tests/readiness.rs) and the cache policy and record structure of [bookmarks](crates/abyss-e2e-api/tests/bookmark.rs), [English phrases](crates/abyss-e2e-api/tests/english_phrase.rs), and [Anki](crates/abyss-e2e-api/tests/anki.rs). The Anki test requests one card first, follows every cursor, then reads the first card and all three JSON Render sections. Check the run output: a single-card source verifies reads but not pagination. Bookmarks and phrases may be empty.
- `mise run --silent qa:e2e:web` runs [Kotlin and Playwright](jvm/abyss-e2e-web/src/test/kotlin/HomeLinksTest.kt) in Chromium. The live `/anki/` journey loads the queue at the default page size, allows the first preview and next-card prefetch, and verifies the final first card's blocks, answer, and explanation. It blocks writes and external resources. Separate browser journeys use synthetic records for grading, bookmark search and refresh, and checking that tab switches reuse cached reads. The suite also checks theme switching, health links, and Scalar.

For a protected Preview, both clients send `ABYSS_PREVIEW_OIDC_TOKEN` only to a unique Abyss deployment URL. Leave it unset for local tests. From a linked checkout, use the project's [development OIDC identity](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/trusted-sources#default-access) to test a Preview without copying a token into your shell history:

```sh
BASE_URL=https://abyss-abcdef123-46ki75s-projects.vercel.app \
  mise exec -- pnpm exec vercel env run -e development -- bash -ec \
  'unset -v "${!NOTION_@}"
   ABYSS_PREVIEW_OIDC_TOKEN="${VERCEL_OIDC_TOKEN:?}" mise run --silent qa:e2e'
```

After changing JVM dependencies, run `mise exec -- gradle -p jvm/abyss-e2e-web dependencies --write-locks` and commit the updated `gradle.lockfile`.

Mise installs the pinned Gradle version. The [Tests workflow](.github/workflows/test.yml) compiles the Kotlin tests on pull requests and pushes to `main`. Only pushes to `main` populate the shared Gradle cache, including runtime dependencies. Pull requests and Preview E2E can restore it but do not save changes.

### Preview automation

The [Preview E2E workflow](.github/workflows/e2e.yml) checks out the exact commit Vercel deployed and reports `Preview E2E` on that commit. Only push trusted code to this repository: the test job can request short-lived GitHub OIDC tokens. Production deployments, forks, Dependabot branches, and outdated branch heads are excluded.

One-time setup:

1. In GitHub **Settings → Environments**, restrict `preview-e2e` to `main`. No stored bypass secret is needed. GitHub loads `repository_dispatch` workflows from `main`, even when testing a feature commit.
2. In Vercel **Settings → Deployment Protection**, enable Vercel Authentication for **All Deployments**. Add [GitHub Actions as a Trusted Source](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/trusted-sources#add-a-github-actions-service) for `46ki75/abyss`, workflow `Preview E2E`, branch `main`, audience `https://github.com/46ki75`. Set **Applies to environments** to **Preview only**.
3. In the same rule, use the [project API](https://vercel.com/docs/rest-api/projects/update-an-existing-project) to require `repository_id` = `1493489014`, `workflow_ref` = `46ki75/abyss/.github/workflows/e2e.yml@refs/heads/main`, `event_name` = `repository_dispatch`, and `environment` = `preview-e2e`. Preserve existing Trusted Sources when updating the rule.
4. In Vercel **Settings → Git**, enable [`repository_dispatch` events](https://vercel.com/docs/git/vercel-for-github#repository-dispatch-events). After the workflow is on `main`, push a feature branch to trigger a new Preview. A rerun uses the original deployment URL and requests a fresh token.
