# Schemata product analytics

Use the same PostHog project key and ingestion host on the web build, running web server and worker. Set `POSTHOG_KEY` and `POSTHOG_HOST` before building. The browser values are embedded at build time. Without a key, collection is disabled. Use a test project or a local collector for QA.

## Dashboards for Pedri

Create two ordered funnels in PostHog. Count unique visitors, allow intervening events and start with a seven-day conversion window. Save each pair of alternative events as one action or one OR step. Adding them as successive steps would require both outcomes.

### Repository exploration

| Step | Event and filter |
| --- | --- |
| 1 | `$pageview` with `$pathname` exactly `/` |
| 2 | `repo_submitted` |
| 3 | `repo_analysis_completed` OR `repo_cached_hit` |
| 4 | `inspector_opened` |
| 5 | `ask_question` |

Break down step 2 by `source`. Save a second version with step 5 filtered to `result = answered`. The first measures intent, the second measures a usable answer. Include a separate funnel starting at step 2 for visitors who bypass the homepage. A newly completed map can subsequently be served from cache. Do not sum the two events to count new analyses. Filter CLI traffic out of production reports.

### Design to signup

| Step | Event and filter |
| --- | --- |
| 1 | `landing_cta_clicked` with `cta = design_uml` |
| 2 | `design_generated` |
| 3 | `export_downloaded` with `surface = design` OR `share_link_created` |
| 4 | `user_signed_up` |

Inspect step 2 by `kind` and `status`. Count successful designs separately from attempts. The order measures signups **after** export or sharing. Features that already require an account will exclude some users from this sequence. A companion report with signup before sharing helps interpret that drop.

## Event reference

Browser events use `track()`. Server events use `captureServer()` and include `channel = server`.

| Event | Origin | Product properties and counting rule |
| --- | --- | --- |
| `$pageview` | Browser | Scrubbed `$current_url`, `$pathname`. Initial render and pathname changes. Query-only and fragment changes do not count. |
| `landing_cta_clicked` | Browser | `cta` is `map_repo`, `try_example`, `design_uml` or `sign_up`. Design links and sending the homepage composer are both entry actions. |
| `repo_submitted` | Browser | `source` is `home`, `repo_page`, `gallery` or `url_swap`. Includes valid submissions and example/gallery choices. Chat switcher uses `repo_page`. Direct repo entries without a referrer approximate URL swaps and may include bookmarks. |
| `repo_analysis_started` | Web | `repo`, `stars`, `kind` |
| `repo_analysis_completed` | Worker | `repo`, `stars`, `parts`, `partial`, `mode`, `codeArrows`, `inferredArrows`, `seconds`, `engine` |
| `repo_analysis_failed` | Worker | `engine`, `reason` from `too_big`, `not_found`, `check_failed`, `layout`, `provider`, `other`. Terminal queue failures only, including exhausted stuck jobs. |
| `repo_cached_hit` | Web | `engine` of the saved analysis. Browser mount confirms a real visit before the server records it. |
| `repo_viewed` | Browser | `repo` on the full repository viewer only |
| `limit_hit` | Web | `kind` and stable `limit` code for design, repo and Ask denials. Design export throttling uses `export_rate`. General feedback has a separate `feedback` kind with `feedback_hourly`. |
| `signup_prompt_shown`, `signup_prompt_clicked` | Browser | `trigger` is `limit`, `save` or `ask_history`. Count a prompt opening and its auth action separately. |
| `inspector_opened` | Browser | `has_evidence` indicates an adjacent edge with supporting evidence. |
| `guide_tab_viewed` | Browser | `tab` is `overview`, `structure`, `flows` or `ask`, including the default overview. |
| `flow_played` | Browser | `steps` count on play or resume |
| `ask_question` | Web | `result` is `answered`, `no_source`, `failed` or `limited`. Also `files` read, `ms`, `signed_in`, `length_bucket` (1-80, 81-240, 241-800). Excludes history reads and clears. |
| `repo_feedback_given` | Web | Saved map or answer rating (1 or -1) and `tags` count. Updates count too. Use the admin dashboard for unique map accuracy. |
| `feedback_submitted` | Web | Optional `rating` (1–5 or null), `tags` count (0) |
| `embed_viewed` | Web | `owner_repo` is SHA-256 hex of lowercase owner/repo. Excludes flagged prefetches. Hashes allow grouping and are not secret. |
| `badge_copied` | Browser | Successful badge copy, no custom fields |
| `markdown_exported` | Browser | Repo guide or design Markdown download click, no custom fields |
| `buildkit_exported` | Web | `milestones` count from a successfully built export. The ZIP builder sets `ExportFile.milestones` from generated milestone files. Ordinary ZIPs do not count. |
| `design_generated` | Web | `status`, `kind`, `diagram_types`, `follow_up`, `seconds`, `llm_calls`, `cost_usd` |
| `export_downloaded` | Browser | `format`, `surface` (design or repo). Counts the download action, not filesystem completion. |
| `user_signed_up` | Web | `method` |
| `guest_chat_saved` | Web | `versions` count |
| `share_link_created`, `account_deleted` | Web | No custom fields |

## Identity and privacy

Anonymous browser identity lives in memory. The browser passes its random guest identifier to participating APIs for analytics only. Session identity takes precedence for signed-in users. Never use the analytics header for access control, ownership or limits. A page reload, browser change or OAuth redirect can break anonymous continuity. The funnels are directional, not billing records.

Product fields are allowlisted in `lib/analytics/privacy.ts`. Never add source code, messages, questions, answers, emails, access tokens or query strings. Only the four enumerated submission origins may be named `source`. Browser autocapture and session recording are disabled. Share tokens and embed slugs are redacted in URL metadata. Normal public repository views still use public owner/name. Server delivery is best effort.

For QA, open a URL with a disposable query marker, submit a repo, inspect a component and ask a question. Check that the marker and question do not occur anywhere in captured payloads. Verify one pageview per pathname change, a single terminal failure after retries, and matching anonymous IDs between the browser and API within a single visit.
