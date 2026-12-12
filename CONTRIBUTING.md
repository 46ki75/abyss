# Contributing

Follow the [local setup](README.md#local-development) first. `mise run setup` installs locked dependencies and the Lefthook pre-commit hook. Before each commit, Lefthook checks formatting and runs Trivy on staged file contents.

- `mise run fmt` formats sources. Rust formatting covers the whole Cargo workspace.
- `mise run --silent license-check` checks dependency licenses with cargo-deny ([policy](deny.toml)) and Trivy ([policy](trivy.yaml)).
- `mise run --silent security-check` scans the repository for dependency vulnerabilities, misconfigurations, and secrets. The [Trivy workflow](.github/workflows/trivy.yml) runs it on pull requests and on demand. Findings fail the check. Trivy excludes development dependencies by default.
- `mise run --silent test` runs hermetic tests. The [Node.js](packages/abyss-http-api-node/tests/readyz.test.ts) and [Rust](crates/abyss-http-api-rust/tests/readyz.rs) readiness tests use the production handlers with a stub repository on a private loopback port. No dev server or credentials are required. Run `mise run --silent node:test` for Vitest alone.
- `mise run --silent check` runs tests, formatting, lint, license, and security checks, including GitHub Actions validation, and builds all three workspaces.
- `mise run smoke` tests routing against the running local Vercel server.

Keep the API prefixes in handlers: [Vercel service rewrites](https://vercel.com/docs/services/routing) preserve the original request path. Place Nitro handlers under `server/routes/api/` rather than a [top-level `api/` directory](https://nitro.build/deploy/providers/vercel#api-routes).
