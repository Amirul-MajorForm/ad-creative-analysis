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
- **Claude analysis.** A drawer that sends the chosen creatives (image, copy and results) to Claude. You get back a creative strategy: what's winning, what isn't, prioritised recommendations and five creative briefs. Every report is kept under **Saved reports**.
- **Dark mode**, a per-client accent colour, and a phone layout with a slide-in menu.

### Goal metrics and markets

Read from your campaign naming convention, e.g. `MY_Meta_OATSIDE_Consideration_CPLV_Traffic_2026`:

- **Market:** the campaign's first part (`MY`; `HK+ID+MY+...` counts as Regional). If there isn't one, the account name is used.
- **Goal metric:** the model token in the name: `CPA`/`CPL` → CPA, `ROAS`, `CPLV`, `CPC`, `CPV`, `CPM`. If there isn't one, the platform's campaign objective decides (awareness → CPM, traffic → CPLV, video views → CPV, sales and leads → CPA).

### Clients

1. Clients set up in Two Minute Reports keep their accounts.
2. Other accounts are grouped by brand from the account name, so `OATSIDE_SG_CPAS_SHOPEE` and `OATSIDE Malaysia` both become **OATSIDE**.
3. To fix a grouping, add `clients.json` to the data folder (or point `CLIENTS_FILE` at one):

```json
{
  "clients": [
    { "name": "TLC", "accent": "plum", "accounts": ["fads:act_1327849474979840"] }
  ],
  "hide": ["fads:act_674743694682068"]
}
```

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
2. **Variables:** `TMR_API_KEY`, `TMR_TEAM_ID`, `ANTHROPIC_API_KEY`, `TMR_CURRENCY` (e.g. `SGD`) and `DASHBOARD_PASSWORD`. Set the password: the Railway URL is public. Don't set `PORT`.
3. **Add Postgres** (project canvas > **+ New** > **Database** > **PostgreSQL**), then in your service's Variables add `DATABASE_URL` as a reference to the Postgres service's `DATABASE_URL`. Creative tests and saved reports are stored there.
4. **Attach a volume** to the service (right-click the service > **Attach Volume**, mount path `/data`). The ad cache and `clients.json` live there, so the first load after a deploy stays fast.
5. **Settings > Networking > Generate Domain** for the URL. Optionally set the healthcheck path to `/healthz`.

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
| `server/analysis.js` | Builds the Claude requests and streams the reports back. |
| `server/store.js` | Saves tests and reports in Postgres or a JSON file. |
| `public/js/*` | The app, as plain ES modules with no build step. |

Each client loads one query per ad account, so a client with 20 accounts takes about 90 seconds the first time; after that it's cached for 12 hours (`CACHE_TTL_HOURS`). Use the refresh button to force a fresh pull.

### Field mapping

| | Meta (`fads`) | TikTok (`ttads`) |
|---|---|---|
| Preview | `ad_creative_image_url` or `ad_creative_thumbnail_url`, `ad_preview_shareable_link` | `video_cover_url`, `video_preview_url` (plays in place) |
| Copy | `ad_creative_title`, `ad_creative_body`, `ad_creative_call_to_action_type` | `ad_text` |
| Objective / status | `campaign_objective`, `ad_effective_status` | `campaign_objective_type`, `ad_operation_status` |
| Conversions / value | `conversions`, `conversion_values` | `conversion`, `total_purchase_value` |
| Landing page views | `website_fb_landing_page_views` | `total_landing_page_view` |
| Hook rate | 3s views / impressions | 2s views / impressions |
| Hold rate (and CPV) | ThruPlays / 3s views | 6s views / 2s views |

## Things to know

- **Preview links expire.** Meta and TikTok image links are signed and expire after a few days. If one breaks, press refresh.
- **Meta videos don't play inside the page.** TMR gives a cover image and a link for them, not the video file. TikTok videos do play.
- **Claude sees video ads as their cover frame**, plus copy and retention numbers, and says so when that limits a conclusion.
- **Confidence on cost metrics is an approximation.** A cost metric such as CPA also depends on price, so the test uses its underlying rate (conversions per click). CPM goals get no significance test.

## Tests

```bash
npm test
```
