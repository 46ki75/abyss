# Abyss

One [Vercel Services](https://vercel.com/docs/services) project with a static Solid 2 frontend and two HTTP APIs.

| Path                                   | Workspace                      | Stack            |
| -------------------------------------- | ------------------------------ | ---------------- |
| `/`                                    | `packages/abyss-web`           | Solid 2, Vite    |
| `/api/node/health`, `/api/node/readyz` | `packages/abyss-http-api-node` | Node.js, Nitro 3 |
| `/api/rust/health`, `/api/rust/readyz` | `crates/abyss-http-api-rust`   | Rust, Axum       |

## Local development

With [mise](https://mise.jdx.dev/) and [rustup](https://rustup.rs/) installed, run from the repository root:

```sh
mise trust
mise install node pnpm cargo-deny cargo-llvm-cov cargo-nextest grcov java gradle trivy jactionlint zizmor
rustup toolchain install --no-self-update
mise run setup
mise run dev
```

Open <http://127.0.0.1:3000>. No Vercel account is required. Run `mise run --silent qa:smoke` in another terminal to check routing across all three services. See [End-to-end tests](CONTRIBUTING.md#end-to-end-tests) to test the public APIs and browser journeys locally or on Vercel Preview.

For Vercel, use the repository root as the project root. Only `packages/abyss-web/dist/client` is served for the frontend. The Solid server bundle is used during prerendering, not deployed as a function.

## Contributing

Read the [contribution guide](CONTRIBUTING.md) before making changes.

## License

Abyss and its workspace packages are licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`).
