# Contributing

Follow the [local setup](README.md#local-development) first. `mise run setup` installs locked dependencies and the Lefthook pre-commit hook. Before each commit, Lefthook checks formatting and runs Trivy on staged file contents.

- `mise run fmt` formats sources. Rust formatting covers the whole Cargo workspace.
- `mise run --silent license-check` checks dependency licenses with cargo-deny ([policy](deny.toml)) and Trivy ([policy](trivy.yaml)).
- `mise run --silent security-check` scans the repository for dependency vulnerabilities, misconfigurations, and secrets. The [Trivy workflow](.github/workflows/trivy.yml) runs it on pull requests and on demand. Findings fail the check. A second vulnerability scan includes test dependencies only for the [web E2E lockfile](jvm/abyss-e2e-web/gradle.lockfile).
- `mise run --silent test` runs hermetic integration tests and Rust doctests without a dev server or credentials.
- `mise run --silent test:integration:hermetic` runs the [Node.js](packages/abyss-http-api-node/tests/readyz.test.ts) and [Rust](crates/abyss-http-api-rust/tests/readyz.rs) readiness tests. Each suite serves production handlers on a private loopback port with a stub repository. To run one suite, prefix the task name with `node:` or `rust:`.
- `mise run --silent check` runs hermetic tests, formatting, lint, license, and security checks, including GitHub Actions validation. It builds all three services and compiles the E2E tests without running them.
- `mise run --silent qa:smoke` tests routing against the running local Vercel server.

Keep the API prefixes in handlers: [Vercel service rewrites](https://vercel.com/docs/services/routing) preserve the original request path. Place Nitro handlers under `server/routes/api/` rather than a [top-level `api/` directory](https://nitro.build/deploy/providers/vercel#api-routes).

## End-to-end tests

With `mise run dev` running, use a second terminal at the repository root:

```sh
mise run --silent qa:e2e:install  # Install headless Chromium once and after Playwright updates
mise run --silent qa:e2e          # Run both suites against http://127.0.0.1:3000
```

- `mise run --silent qa:e2e:api` checks both public readiness endpoints with [Rust and reqwest](crates/abyss-e2e-api/tests/readiness.rs). No browser is required.
- `mise run --silent qa:e2e:web` follows the home page's health links in Chromium with [Kotlin and Playwright](jvm/abyss-e2e-web/src/test/kotlin/HealthLinksTest.kt).

To test a Vercel Preview instead, set `BASE_URL` to a unique deployment URL accessible without signing in. No local server is needed:

```sh
BASE_URL=https://your-deployment.vercel.app mise run --silent qa:e2e
```

After changing JVM dependencies, run `mise exec -- gradle -p jvm/abyss-e2e-web dependencies --write-locks` and commit the updated `gradle.lockfile`.
