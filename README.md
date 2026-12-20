# Abyss

One [Vercel Services](https://vercel.com/docs/services) project with a static Solid 2 frontend and two HTTP APIs.

| Path                                                                                                       | Workspace                      | Stack                           |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------- |
| `/`, `/english-phrase`, `/anki`, `/docs`, `/openapi.json`                                                  | `packages/abyss-web`           | Solid 2, Elmethis, Vite, Scalar |
| `/api/node/health`, `/api/node/readyz`                                                                     | `packages/abyss-http-api-node` | Node.js, Nitro 3                |
| `/api/rust/health`, `/api/rust/readyz`, `/api/rust/bookmark`, `/api/rust/english-phrase`, `/api/rust/anki` | `crates/abyss-http-api-rust`   | Rust, Axum                      |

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

Each page has a static HTML entry point for direct visits and reloads. After hydration, Solid Router switches between Bookmarks, English phrases, and Anki without reloading the document. API resources and the Scalar reference use native browser navigation.

TanStack Query keeps collection data in memory across tab switches, not in persistent browser storage. Bookmarks and English phrases can reuse results for 30 minutes. Anki can resume a complete review pass for up to five minutes, unless a future card reaches its review time. The server determines which cards are due. Manual refresh bypasses the cache, and reloading the document clears it.

## Notion collections

The Rust API uses one `NOTION_TOKEN` per environment for bookmarks, English phrases, and [Anki](#anki). Share only the required databases with the connection. Bookmarks and English phrases only need **Read content**. Anki also needs **Insert content** and **Update content**. These [capabilities](https://developers.notion.com/reference/capabilities) apply to the connection, not just the Anki database.

Each collection needs its own [data source](https://developers.notion.com/reference/query-a-data-source) ID, not the database ID. In Notion, open the database settings, select **Manage data sources**, then choose **Copy data source ID** from the source’s menu.

For local access, put the settings in the ignored root `.env.local` (or use `vercel env pull` from a linked checkout) and restart `mise run dev`. If the token or a source ID is missing or blank, the affected endpoint returns HTTP 500 without contacting Notion. Other routes and hermetic tests still work. Keep production data out of Preview and local development.

### Bookmarks

Set `NOTION_BOOKMARK_DATA_SOURCE_ID`. The source must have `Name` (title), `URL` (URL), `Tag` (select), and `NSFW` and `Favorite` (checkboxes).

The home page shows favorites and groups bookmarks by tag in Notion's order. Search names or URLs to see up to five matches. Press Enter to open the first result in a new tab, or use a card's edit icon to open its page in Notion.

`GET /api/rust/bookmark` returns `id`, `name`, `url`, `favicon`, `tag`, `nsfw`, `favorite`, and `notion_url` for each page. The site searches these records in memory without embedding them in the static build.

### English phrases

Open [English phrases](http://127.0.0.1:3000/english-phrase/) to practice one phrase at a time in Notion's order. Press **↑**, **W**, or **K** to replay available audio and **→**, **D**, or **L** to advance. The last phrase wraps back to the first. Voice recordings stay in the browser.

Set `NOTION_ENGLISH_PHRASE_DATA_SOURCE_ID`. After hydration, TanStack Query fetches `GET /api/rust/english-phrase` and keeps the list in memory. Use Refresh to reload it, including any expiring audio URLs. The API returns `{ id, description, text, tts, spec, url }[]`. `id` and `url` identify the original Notion page.

- `Title` (title) supplies `description`.
- `Text` (rich text) supplies both `text`, joined without trimming, and `spec`, a flat [JSON Render spec](https://github.com/46ki75/elmethis/tree/main/packages/json-render#document-blocks) for the Elmethis block catalog. Follow `children` from `spec.elements[spec.root]` for display order. Phrases use a `Paragraph` unless they contain display math. In that case, a `Row` contains `Katex` elements and a `Paragraph` for each group of consecutive inline runs. [Nia](https://docs.rs/nia/0.4.0/nia/fn.convert_rich_texts.html) preserves HTTP(S) links and relative references. Other destinations, including `mailto:` and `tel:`, render as plain text.
- `TTS` (optional URL or files) supplies `tts`: the URL, the first hosted or external file URL, or `null` when absent or empty.

### Anki

Open [Anki](http://127.0.0.1:3000/anki/) to review cards in order of their next review, including cards that are not due yet. **Due** counts cards marked due by the server. Press **Enter** or **Space** to reveal the back and explanation. Grade with **Q** (Forgetful), **W** (Incorrect), **E** (Almost), **A** (Lucky), **S** (Correct), or **D** (Confident). The reviewer advances only after the server confirms the grade.

On a first visit, you can read and reveal the first card while the remaining queue pages load. Totals, grading, flagging, and creation wait for the complete queue. If a later page changes the first card, the reviewer replaces the preview and hides the answer. If pagination fails, refresh the queue to try again.

Use **New** to create a blank card, **Edit** to open the current card in Notion, and the flag to mark it for manual review. **Refresh card** reloads the current card's content. **Refresh Anki queue** starts a new pass, including newly created cards. The browser prefetches the next card's content without displaying it. Confirmed grades and flags update the cached pass. Creation or an unconfirmed write invalidates it.

Set `NOTION_ANKI_DATA_SOURCE_ID` to the shared card collection. The API creates cards in this source and checks that existing cards belong to it before updating them.

Keep [Vercel Authentication for All Deployments](https://vercel.com/docs/deployment-protection#all-deployments) enabled. There is no second login or per-user authorization: anyone who can access the deployment, including through a protection bypass, can modify cards. Use a test database and a nonproduction connection for Preview and local development.

Use these exact Notion property names: `title` (title), `description` (rich text), `tags` (multi-select), `isReviewRequired` (checkbox), `easeFactor` and `repetitionCount` (numbers), and `nextReviewAt` (date). The server converts [Notion dates](https://developers.notion.com/reference/page-property-values#date) with an offset or named time zone to UTC. Dates without a time are due at midnight UTC.

For existing cards, a blank `nextReviewAt` means due now, a blank `easeFactor` defaults to 2.5, and a blank `repetitionCount` defaults to 0. Each default applies independently. Reading or flagging a card does not fill in blank cells. Grading saves the updated schedule to Notion.

| Method | Path under `/api/rust/anki` | Behavior                                                                                                                                                         |
| ------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | Collection root             | Returns `{ items, next_cursor }` in Notion’s ascending `nextReviewAt` order. Pass `page_size` (1–100, default 100) and `next_cursor` until the cursor is `null`. |
| GET    | `/{page_id}`                | Returns card metadata including the server-calculated `is_due`.                                                                                                  |
| GET    | `/{page_id}/blocks`         | Returns independent `front`, `back`, and `explanation` JSON Render specs for the Elmethis block catalog.                                                         |
| POST   | Collection root             | Send `{}` or `{ "title": "Example" }` to create an immediately due card with ease 2.5, zero repetitions, and three blank sections.                               |
| PATCH  | `/{page_id}`                | Set `is_review_required`, `in_trash`, or both. `in_trash: true` moves the page to Notion Trash, not the archive. Use `false` to restore it.                      |
| POST   | `/{page_id}/reviews`        | Send `{ "rating": 4 }`. The server reads the stored schedule, computes and saves the new one, and returns the saved metadata.                                    |

The queue supports up to [10,000 results per Notion query](https://developers.notion.com/reference/query-a-data-source#pagination-limit). If Notion marks a query incomplete, the list endpoint returns HTTP 502 (`Incomplete Anki query`) instead of a partial queue. Reducing `page_size` does not change this limit.

Edit content in Notion. Use plain, unlinked text for the top-level Heading 1 markers `front`, `back`, and `explanation`. Matching ignores case, surrounding whitespace, links, and custom emoji. A fully linked `Back` heading does not switch sections, so the answer could appear on the front. Nested headings do not switch sections. Content before the first marker belongs to the front.

Fetch the blocks again to refresh expiring file URLs. If any section exceeds Elmethis’s 64-level nesting limit (including generated list and layout elements), the blocks endpoint returns HTTP 500 rather than a partially visible card.

Ratings 0–2 reset the repetition count and schedule a review in 12 hours. Ratings 3–5 advance the count and use the updated ease factor, with a maximum interval of 91.25 days. Unlike the original client, the server keeps the ease factor at or above 1.0 on successful reviews so repeated grade 3s cannot schedule a review in the past. Submit one review at a time. Creation and grading are not idempotent: if a response is lost, check Notion or reload the card before submitting again.

## Contributing

Read the [contribution guide](CONTRIBUTING.md) before making changes.

## License

Abyss and its workspace packages are licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`).
