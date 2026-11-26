# MajorCanvas

An internal creative performance dashboard for the agency. It shows every Meta and TikTok ad that ran (the current year by default), pulled from the [Two Minute Reports API](https://twominutereports.com/help/api), with each creative's preview next to its results. It also tracks creative tests and has Claude write creative strategy from the ads themselves.

It follows MajorView's design language, in indigo instead of blue so the two apps are easy to tell apart.

## What's in it

- **Homepage.** The top 3 and bottom 3 ads in a market (SG by default), shown as the actual ad: Meta ads as the feed post, TikTok ads as the vertical video. Each ad is ranked on its goal metric against its own account's median, so clients with different goals compare fairly. Ads under SGD 200 spend (`HOME_MIN_SPEND`) are left out. The ranking builds in the background and is cached for the day.
- **Creatives** (per client):
  - Headline callouts: spend on creatives more than 2x worse than the median, and the winners to scale. Each links to the filtered list.
  - KPI tiles, then a gallery or a table.
  - Filters for market, platform, date range, format, flagged, winners and "in a test". Duplicate ads of one creative are grouped.
  - Each creative's goal metric is highlighted, with winner and loser badges and paused or ended status.
  - The table has a sticky name column, sortable headers, crosshair hover, expandable rows for the ads behind each creative, and a totals row.
  - Click a creative for the full copy, all metrics and a larger preview. TikTok videos play in place; Meta videos open in Meta's preview.
- **Creative tests.** Tick creatives, then **Add to creative test**, to start a test or add to one.
  - Creatives in a test get a teal flask marker, and the **Creative tests** tab lists live and completed tests.
  - Each test shows the hypothesis, progress against time and budget, the leader on the goal metric, and how confident that result is (95% is the bar).
  - It also estimates the days still needed, shows each variant as the actual ad with its numbers, and has a button to ask Claude to read the test.
- **Claude analysis.** A drawer with two tabs, for the market selected in the header:
  - **Strategy**: sends the chosen creatives (images, copy and results; 3 frames each from the top 6 videos) to Claude for a creative strategy: what's winning, what isn't, prioritised recommendations and five creative briefs, written for that market.
  - **ROAST score**: scores 1 to 5 creatives with the ROAST framework (below).
  - Analyses run on the server. Minimise the drawer and they keep going in a dock at the bottom right, across pages and even if you close the tab. Every result is kept under **Saved reports**.
- **Markets and currency.** Pick a market in the header (it opens on the client's biggest one). Money is shown in that market's currency, e.g. "MYR 1,234.56". When an account bills in another currency (an SGD account running MY campaigns), Two Minute Reports converts it. "All markets" shows spend per currency and doesn't compare costs across currencies.
- **Dark mode**, a per-client accent colour, and a phone layout with a slide-in menu.

### ROAST

ROAST by MajorForm (Rapid Output Assessment & Strategy Tool) scores creatives on two layers:

- **Creative Power:** hook strength, emotional pull and brand linkage.
- **Message Mechanics:** message clarity, audience fit and CTA logic.

Claude scores each dimension from 1 to 10. MajorCanvas then works out the layer averages and the funnel-weighted ROAST score:

| Objective | Creative Power | Message Mechanics |
|---|---|---|
| Reach, Video Views | 65% | 35% |
| Traffic, or not set | 50% | 50% |
| Purchase, Leads, Installs | 40% | 60% |

Each ROAST also includes the quadrant, a diagnosis of dimensions scoring 7 or below (awareness stage and trust signals included), three rewritten headlines, a CTA and a visual direction. It also shows how the creative actually performed next to the prediction.

- **Modes:** 1 creative gets a full ROAST. 2 or 3 are compared side by side. 4 or 5 are each scored on their own.
- **Videos:** MajorCanvas sends 6 evenly spaced frames from the actual video file. Both Meta and TikTok provide the file through Two Minute Reports. If a platform doesn't, you can upload the video in the drawer.
- **Context:** the objective (prefilled from the goal metric), target audience, brand and an optional focus question. These are remembered per client and market.
- **Badges:** scored creatives show a ROAST badge on their card.

### Goal metrics and markets

Read from your campaign naming convention, e.g. `MY_Meta_OATSIDE_Consideration_CPLV_Traffic_2026`:

- **Market:** the campaign's first part (`MY`; `HK+ID+MY+...` counts as Regional). If there isn't one, the account name is used.
- **Goal metric:** the model token in the name: `CPA`/`CPL` → CPA, `ROAS`, `CPLV`, `CPC`, `CPV`, `CPM`. If there isn't one, the platform's campaign objective decides (awareness → CPM, traffic → CPLV, video views → CPV, sales and leads → CPA).
- **Brand or E-commerce:** an ad is **E-commerce** when its account or campaign name names a marketplace (Shopee, Lazada, Tokopedia, Redmart, Amazon, Zalora, TikTok Shop), CPAS, e-commerce/ecom, DPA, a catalog or GMV, or when it runs a catalog sales objective. Everything else is **Brand**. The Creatives top bar (when a client has both) and the homepage have an All / Brand / E-commerce toggle. The word list is `ECOM_WORDS` in `server/classify.js`.

### Phones

The live app works on phones: the sidebar becomes a menu, the top bar's filters scroll sideways in one row, creatives show two to a row, ticked creatives get an action bar pinned to the bottom, and metric explanations open on tap.

### Clients

1. Clients set up in Two Minute Reports keep their accounts.
2. Other accounts are grouped by brand from the account name, so `OATSIDE_SG_CPAS_SHOPEE` and `OATSIDE Malaysia` both become **OATSIDE**.
3. Only the clients listed in `config/clients.json` are shown. They are matched by name or first word, ignoring case:

```json
{
  "include": ["OATSIDE", "Yoga Movement", "Blackmores", "Strong", "NOBO"],
  "clients": [],
  "hide": []
}
```

To add or drop a client, edit `include` and redeploy (or empty it to show every client). The same file can also move accounts between clients, set a client's accent, or hide accounts:

```json
{
  "include": ["OATSIDE"],
  "clients": [{ "name": "OATSIDE", "accent": "green", "accounts": ["ttads:7216573742091091970"] }],
  "hide": ["fads:act_674743694682068"]
}
```

A `clients.json` in the data folder (the Railway volume), or a file at `CLIENTS_FILE`, takes priority over the one in the repo.

A **Demo client** with sample data is listed after the real clients. It lets you try every feature (tests, ROAST, Claude analysis, video) without touching a real account.
- **Data:** generated by MajorCanvas for a made-up brand, Brightleaf, and never fetched from Two Minute Reports. It's left out of the homepage rankings.
- **Claude features:** they show pre-written sample results instantly, so they cost nothing (see "Pitch demo deployment" below). Set `DEMO_LIVE_CLAUDE=1` to run live Claude on the demo data instead.
- **Hiding it:** set `SHOW_DEMO_CLIENT=0`.

Accounts are written `connector:accountId` (`fads` = Meta, `ttads` = TikTok). Accents: `indigo`, `plum`, `green`, `blue`.

## Running it

Requires Node 20+.

```bash
npm install
```

```bash
cp .env.example .env
```

Fill in `TMR_API_KEY` and `TMR_TEAM_ID`, plus `ANTHROPIC_API_KEY` for the analysis. Every setting is explained in `.env.example`.

```bash
npm start
```

To try it with made-up data and no keys:

```bash
npm run demo
```

## Deploying on Railway

Railway detects Node from `package.json` and runs `npm start`; the server listens on the `PORT` Railway provides.

1. **New Project** > **Deploy from GitHub repo**, pick this repository. Set the branch under **Settings > Source** if it isn't the default.
2. **Variables:** `TMR_API_KEY`, `TMR_TEAM_ID`, `ANTHROPIC_API_KEY` and `DASHBOARD_PASSWORD`. Set the password: the Railway URL is public. Don't set `PORT`, and leave `TMR_CURRENCY` unset so each market shows its own currency.
3. **Add Postgres** (project canvas > **+ New** > **Database** > **PostgreSQL**), then in your service's Variables add `DATABASE_URL` as a reference to the Postgres service's `DATABASE_URL`. Creative tests and saved reports are stored there.
4. **Attach a volume** to the service (right-click the service > **Attach Volume**, mount path `/data`). The ad cache and `clients.json` live there, so the first load after a deploy stays fast.
5. **Settings > Networking > Generate Domain** for the URL. Optionally set the healthcheck path to `/healthz`.

## Pitch demo deployment

A second, separate copy of MajorCanvas for pitch clients. It shows only the demo brand, Brightleaf (a made-up plant-based drinks brand), with sample Meta and TikTok ads in Singapore and Malaysia.
- **No real data:** it has no Two Minute Reports key, so your real client data isn't just hidden, it isn't there at all.
- **No Claude costs:** it has no Anthropic key. ROAST, Claude analysis and test reads show pre-written sample results (`server/canned.js`), labelled as sample analysis, in the same layout as real ones.
  - ROAST scores and wording are fixed per demo creative.
  - Strategy reports and test reads are filled in with the demo numbers on screen, so they always agree with what the prospect sees.

To set it up on Railway:

1. In the same Railway project, **+ New** > **GitHub Repo**, and pick this repository again. Set the branch under **Settings > Source**.
2. **Variables** for this new service only:
   - `DEMO_MODE` = `1`
   - `DASHBOARD_PASSWORD` = a password for the pitch (different from your team's)

   Do **not** add `TMR_API_KEY`, `TMR_TEAM_ID`, `ANTHROPIC_API_KEY` or `DATABASE_URL` to it.
3. **Settings > Networking > Generate Domain** for its own URL. You can rename the domain, e.g. `majorcanvas-demo`.
4. Share the URL and the pitch password. Any username works.

Anything a prospect creates there (creative tests, saved reports) stays in that copy and is cleared on the next deploy unless you attach a volume. To reset the demo for the next pitch, redeploy it.

## How it works

```
browser (public/js)  ──>  Express server (server/)  ──>  Two Minute Reports API
                                                   ├──>  Claude API
                                                   └──>  Postgres or JSON file (tests, reports)
```

| File | What it does |
|---|---|
| `server/tmr.js` | TMR REST client. Run-query allows **15 requests a minute and 500 an hour**, so queries run one at a time about 4 seconds apart. Your clicks jump ahead of background work (the homepage ranking). It retries 429 and 503 errors, and splits the date range in half on a 504. |
| `server/platforms.js` | Fields per platform and how rows become one ad shape. Only additive metrics are fetched; ratios are calculated afterwards so they stay correct when ads are grouped. |
| `server/classify.js` | Market, goal metric, status and brand from names. |
| `server/clients.js` | Groups accounts into clients. |
| `server/data.js` | Cached ad loading and the homepage ranking job. |
| `server/experiments.js` | Creative test results and the confidence calculation (a two-proportion test on the goal metric's underlying rate, e.g. conversions per click for CPA). |
| `server/analysis.js` | Builds the strategy and test-read requests to Claude. |
| `server/roast.js` | ROAST: prompts, JSON schemas, scoring maths. |
| `server/demo.js`, `server/canned.js` | Demo brand, sample ads and mock artwork; pre-written ROAST, strategy and test-read results for it. |
| `server/media.js` | Video frames and image compression with ffmpeg (bundled via `ffmpeg-static`, so nothing to install on Railway). |
| `server/jobs.js` | Runs Claude work in the background and lets the page poll for progress. |
| `server/store.js` | Saves tests and reports in Postgres or a JSON file. |
| `public/js/*` | The app, as plain ES modules with no build step. |

A client's accounts are fetched in batches of up to 8 per query (`TMR_BATCH_ACCOUNTS`), so OATSIDE's 30 accounts take about 4 to 6 queries rather than 30. A batch that times out is split in half automatically. After that the data is cached for 12 hours (`CACHE_TTL_HOURS`); use the refresh button to force a fresh pull.

### Field mapping

| | Meta (`fads`) | TikTok (`ttads`) |
|---|---|---|
| Preview | `ad_creative_image_url` or `ad_creative_thumbnail_url`, `ad_creative_video_url` (video file), `ad_preview_shareable_link` | `video_cover_url`, `video_preview_url` (video file) |
| Currency | `account_currency` | `advertiser_currency` |
| Copy | `ad_creative_title`, `ad_creative_body`, `ad_creative_call_to_action_type` | `ad_text` |
| Objective / status | `campaign_objective`, `ad_effective_status` | `campaign_objective_type`, `ad_operation_status` |
| Conversions / value | `conversions`, `conversion_values` | `conversion`, `total_purchase_value` |
| Landing page views | `website_fb_landing_page_views` | `total_landing_page_view` |
| Hook rate | 3s views / impressions | 2s views / impressions |
| Hold rate (and CPV) | ThruPlays / 3s views | 6s views / 2s views |

## Things to know

- **Preview links expire.** Meta and TikTok image links are signed and expire after a few days. If one breaks, press refresh.
- **Videos play inside the page** for both Meta and TikTok. They stream through MajorCanvas's own server, because the platforms' video links can refuse other websites and expire (TikTok's within hours). When a link has expired, the server fetches a fresh one from Two Minute Reports and retries. If a platform still refuses, the page says so and links to the ad on the platform. The reason shows in the Railway logs as `video ...: platform returned ...`.
- **Running analyses live in server memory.** A redeploy stops any that are still running; finished ones are already saved.
- **Exchange rates are Two Minute Reports'.** Converted amounts can differ slightly from what the ad platform bills.
- **Confidence on cost metrics is an approximation.** A cost metric such as CPA also depends on price, so the test uses its underlying rate (conversions per click). CPM goals get no significance test.

## Tests

```bash
npm test
```
