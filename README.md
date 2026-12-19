# Abyss

One [Vercel Services](https://vercel.com/docs/services) project with a static Solid 2 frontend and two HTTP APIs.

| Path                                                                                     | Workspace                      | Stack                           |
| ---------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------- |
| `/`, `/english-phrase`, `/docs`, `/openapi.json`                                         | `packages/abyss-web`           | Solid 2, Elmethis, Vite, Scalar |
| `/api/node/health`, `/api/node/readyz`                                                   | `packages/abyss-http-api-node` | Node.js, Nitro 3                |
| `/api/rust/health`, `/api/rust/readyz`, `/api/rust/bookmark`, `/api/rust/english-phrase` | `crates/abyss-http-api-rust`   | Rust, Axum                      |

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

To preview components without starting the services, run `mise run --silent storybook`. See [Web components](CONTRIBUTING.md#web-components) for the Vitest and Chromium test commands.

For Vercel, use the repository root as the project root. Only `packages/abyss-web/dist/client` is served for the frontend. The Solid server bundle is used during prerendering, not deployed as a function.

## Notion collections

The Rust API reads bookmarks and English phrases from separate Notion data sources. Set `NOTION_TOKEN` to a read-only connection token with access to the databases you want to use. Each endpoint also needs its own [data source](https://developers.notion.com/reference/query-a-data-source) ID, not the database ID. In Notion, open the database settings, select **Manage data sources**, then choose **Copy data source ID** from the source’s menu.

For local access, put the settings in the ignored root `.env.local` (or use `vercel env pull` from a linked checkout) and restart `mise run dev`. If the token or a source ID is missing or blank, the affected endpoint returns HTTP 500 without contacting Notion. Other routes and hermetic tests still work. Keep production data out of Preview and local development.

### Bookmarks

Set `NOTION_BOOKMARK_DATA_SOURCE_ID`. The source must have `Name` (title), `URL` (URL), `Tag` (select), and `NSFW` and `Favorite` (checkboxes).

The home page shows favorites and groups bookmarks by tag in Notion's order. Search names or URLs to see up to five matches. Press Enter to open the first result in a new tab, or use a card's edit icon to open its page in Notion.

After hydration and on manual refresh, the browser calls `GET /api/rust/bookmark`. This read-only endpoint returns `id`, `name`, `url`, `favicon`, `tag`, `nsfw`, `favorite`, and `notion_url` for each page. The site searches these records in memory without embedding them in the static build or persisting them to browser storage.

### English phrases

Open [English phrases](http://127.0.0.1:3000/english-phrase/) to practice one phrase at a time in Notion's order. Press **↑**, **W**, or **K** to replay available audio and **→**, **D**, or **L** to advance. The last phrase wraps back to the first. Voice recordings stay in the browser.

Set `NOTION_ENGLISH_PHRASE_DATA_SOURCE_ID`. After hydration, TanStack Query fetches `GET /api/rust/english-phrase` and keeps the list in memory. Use Refresh to reload it, including any expiring audio URLs. The API returns `{ id, description, text, tts, spec, url }[]`. `id` and `url` identify the original Notion page.

- `Title` (title) supplies `description`.
- `Text` (rich text) supplies both `text`, joined without trimming, and `spec`, a flat [JSON Render spec](https://github.com/46ki75/elmethis/tree/main/packages/json-render#document-blocks) for the Elmethis block catalog. Follow `children` from `spec.elements[spec.root]` for display order. Phrases use a `Paragraph` unless they contain display math. In that case, a `Row` contains `Katex` elements and a `Paragraph` for each group of consecutive inline runs. [Nia](https://docs.rs/nia/0.4.0/nia/fn.convert_rich_texts.html) preserves HTTP(S) links and relative references. Other destinations, including `mailto:` and `tel:`, render as plain text.
- `TTS` (optional URL or files) supplies `tts`: the URL, the first hosted or external file URL, or `null` when absent or empty.

## Contributing

Read the [contribution guide](CONTRIBUTING.md) before making changes.

## License

Abyss and its workspace packages are licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`).
