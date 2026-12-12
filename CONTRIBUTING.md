# Contributing

Follow the [local setup](README.md#local-development) first. `mise run setup` installs locked dependencies and the Lefthook pre-commit formatting check.

- `mise run fmt` formats sources. Rust formatting covers the whole Cargo workspace.
- `mise run --silent license-check` checks dependency licenses with cargo-deny ([policy](deny.toml)) and Trivy ([policy](trivy.yaml)).
- `mise run check` checks formatting and licenses, runs TypeScript and Clippy, and builds all three workspaces.
- `mise run smoke` tests routing against the running local Vercel server.

Keep the API prefixes in handlers: [Vercel service rewrites](https://vercel.com/docs/services/routing) preserve the original request path. Place Nitro handlers under `server/routes/api/` rather than a [top-level `api/` directory](https://nitro.build/deploy/providers/vercel#api-routes).
