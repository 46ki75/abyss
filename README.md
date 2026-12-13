# Abyss

One [Vercel Services](https://vercel.com/docs/services) project with a static Solid 2 frontend and two HTTP APIs.

| Path                                                         | Workspace                      | Stack                 |
| ------------------------------------------------------------ | ------------------------------ | --------------------- |
| `/`, `/docs`, `/openapi.json`                                | `packages/abyss-web`           | Solid 2, Vite, Scalar |
| `/api/node/health`, `/api/node/readyz`                       | `packages/abyss-http-api-node` | Node.js, Nitro 3      |
| `/api/rust/health`, `/api/rust/readyz`, `/api/rust/bookmark` | `crates/abyss-http-api-rust`   | Rust, Axum            |

## Local development

With [mise](https://mise.jdx.dev/) and [rustup](https://rustup.rs/) installed, run from the repository root:

```sh
mise trust
mise install node pnpm cargo-deny cargo-llvm-cov cargo-nextest grcov java gradle trivy jactionlint zizmor
rustup toolchain install --no-self-update
mise run setup
mise run dev
```

Open <http://127.0.0.1:3000> or the [Scalar API reference](http://127.0.0.1:3000/docs). No Vercel account is required. Scalar loads the [combined OpenAPI document](http://127.0.0.1:3000/openapi.json) and sends test requests to the same deployment.

Run `mise run --silent qa:smoke` in another terminal to check routing across all three services. See [End-to-end tests](CONTRIBUTING.md#end-to-end-tests) to test the public APIs and browser journeys locally or on Vercel Preview.

For Vercel, use the repository root as the project root. Only `packages/abyss-web/dist/client` is served for the frontend. The Solid server bundle is used during prerendering, not deployed as a function.

## Notion bookmarks

`GET /api/rust/bookmark` returns all bookmarks in Notion's order. It reads the data source on each request and returns `id`, `name`, `url`, `favicon`, `tag`, `nsfw`, `favorite`, and `notion_url` for each page. It does not create or modify pages.

The bookmark endpoint requires both server environment variables:

- `NOTION_TOKEN`: a read-only connection token with access to the bookmark database.
- `NOTION_BOOKMARK_DATA_SOURCE_ID`: the [data source](https://developers.notion.com/reference/query-a-data-source) ID, not the database ID. In Notion, open the database settings, select **Manage data sources**, then choose **Copy data source ID** from the source’s menu.

If either value is missing or blank, the endpoint returns HTTP 500 without contacting Notion. The data source must have `Name` (title), `URL` (URL), `Tag` (select), `NSFW` and `Favorite` (checkboxes).

For local access, put these settings in the ignored root `.env.local` (or use `vercel env pull` from a linked checkout) and restart `mise run dev`. Neither setting is needed for health, readiness, or hermetic tests. Keep production data out of Preview and local development.

## Contributing

Read the [contribution guide](CONTRIBUTING.md) before making changes.

## License

Abyss and its workspace packages are licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`).
