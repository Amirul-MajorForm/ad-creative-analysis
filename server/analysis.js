// Claude creative strategy analysis.
//
// Sends creatives (image + copy + performance) to Claude and streams back a
// markdown report. Two modes: a creative strategy review of a set of
// creatives, and a read of one creative test.
import Anthropic from "@anthropic-ai/sdk";
import { GOALS, MARKET_NAMES } from "./classify.js";
import { videoFrames, compressedImage } from "./media.js";

const MODEL = process.env.ANALYSIS_MODEL || "claude-opus-5-5";
const EFFORT = process.env.ANALYSIS_EFFORT || "high";
const MAX_IMAGES = Number(process.env.ANALYSIS_MAX_IMAGES) || 24;
// Top videos get frames from through the video instead of just the cover.
const VIDEO_CREATIVES = Number(process.env.ANALYSIS_VIDEO_CREATIVES ?? 6);
const FRAMES_PER_VIDEO = 3;
const MAX_IMAGE_BYTES = 4.5 * 1024 * 1024; // API limit is 5MB per image
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

let client;
function getClient() {
  // Resolves ANTHROPIC_API_KEY (or another configured credential) from env.
  client ??= new Anthropic();
  return client;
}

export function claudeConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

const SHARED_RULES = `How to work:
- Ground every claim in the data and the creatives provided. Cite creatives by their number, e.g. [#3], whenever you make a point about them.
- Each creative has a goal metric taken from its campaign (CPA, ROAS, CPLV = cost per landing page view, CPC, CPV = cost per ThruPlay or 6-second view, CPM). Judge each creative on its own goal metric, relative to the benchmarks provided, not generic industry numbers. Weigh results by spend: a creative with tiny spend is a weak signal, so say so instead of over-reading it.
- For video ads you only see the cover frame plus the copy and retention metrics (hook rate = 2-3s views / impressions, hold rate = ThruPlays or 6s views / hook views). Be explicit when a conclusion about a video rests on the cover frame alone.
- Be direct and specific. Write numbers with units ("SGD 117.96", "1.60%", "2.45x"). Short, plain sentences in sentence case.`;

const STRATEGY_PROMPT = `You are a senior paid social creative strategist at a performance marketing agency. You review a brand's ad creatives alongside their delivery data and turn that into a creative strategy the team can brief from next week.

${SHARED_RULES}
- Look for patterns across creatives, not one-off commentary: visual style, people vs product, UGC vs polished, text overlay, offer framing, hook angle, copy length, CTA, format.
- Recommendations must be concrete enough to brief a designer or creator.

Write the report in GitHub-flavoured markdown with exactly these sections:
## Summary
Three to five bullets: what is working, what is not, and the single biggest opportunity.
## What's winning
One "### " heading per pattern, then two or three sentences of evidence. End each with a line "Evidence: [#n], [#n]".
## What's underperforming
Same format as What's winning.
## Recommendations
A numbered list, highest impact first. Each item: **the action as a verb phrase** (High impact / Medium / Low), then why (cite creatives and numbers), then "Measure: ..." on its own line.
## Next creatives to brief
Five concepts. For each a "### " heading with the concept name, then bullet lines for Format, Hook (first 3 seconds or headline), Visual, Copy angle, CTA and Tests (the hypothesis).
Keep the whole report tight.`;

const TEST_PROMPT = `You are a senior paid social creative strategist reading the result of a creative A/B test for the agency team.

${SHARED_RULES}
- The creatives are the test's variants (labelled). The statistics provided are computed by the dashboard; use them, do not recompute different ones. If the result is not conclusive, say so plainly and do not declare a winner.

Write in GitHub-flavoured markdown with exactly these sections:
## Verdict
One or two sentences: which variant is ahead on the goal metric, by how much, and whether it is conclusive.
## Why it's winning (or why there's no clear winner)
What differs between the variants (visuals, hook, copy, offer) and how that shows in the metrics.
## What to do now
Two to four concrete actions as a numbered list (e.g. keep running N days, scale the leader, pause the loser).
## What to test next
Two follow-up test ideas, each with a hypothesis and the variable being tested.`;

const fmt = {
  money: (v, cur) => (v == null ? "-" : `${cur ? cur + " " : ""}${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`),
  pct: (v) => (v == null ? "-" : `${(v * 100).toFixed(2)}%`),
  int: (v) => (v == null ? "-" : Math.round(v).toLocaleString("en-US")),
  x: (v) => (v == null ? "-" : `${v.toFixed(2)}x`),
};
const goalValue = (ad, cur) => {
  const v = ad[ad.goal];
  if (v == null) return "-";
  return ad.goal === "roas" ? fmt.x(v) : fmt.money(v, cur);
};

function median(values) {
  const v = values.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

function benchmarks(ads) {
  const currencies = [...new Set(ads.map((a) => a.currency).filter(Boolean))];
  const cur = currencies.length === 1 ? currencies[0] : null;
  const sum = (k) => ads.reduce((s, a) => s + (a[k] || 0), 0);
  const spend = sum("spend");
  const impressions = sum("impressions");
  const clicks = sum("clicks");
  const videos = ads.filter((a) => a.format === "video");
  const lines = [
    `Creatives: ${ads.length} (${videos.length} video)`,
    currencies.length > 1 ? `Currencies: ${currencies.join(", ")} (costs are only comparable within one currency)` : `Total spend: ${fmt.money(spend, cur)}`,
    `Blended CTR: ${fmt.pct(impressions ? clicks / impressions : null)}`,
    `Median hook rate (video): ${fmt.pct(median(videos.map((a) => a.hookRate)))}`,
    `Median hold rate (video): ${fmt.pct(median(videos.map((a) => a.holdRate)))}`,
  ];
  const goals = [...new Set(ads.map((a) => a.goal))];
  for (const g of goals) {
    const group = ads.filter((a) => a.goal === g);
    const med = currencies.length > 1 && g !== "roas" ? null : median(group.map((a) => a[g]));
    if (med == null && g !== "roas" && currencies.length > 1) continue;
    lines.push(`Median ${GOALS[g].label} among the ${group.length} creatives with goal ${GOALS[g].label}: ${g === "roas" ? fmt.x(med) : fmt.money(med, cur)}`);
  }
  return lines.join("\n");
}

function describeAd(ad, n) {
  const cur = ad.currency;
  const lines = [
    `[#${n}]${ad.variantLabel ? ` Variant ${ad.variantLabel} |` : ""} ${ad.platformLabel} | ${ad.format} | ${MARKET_NAMES[ad.market] || ad.market} | status: ${ad.status}`,
    `Creative name: ${ad.adName}`,
    `Campaign: ${ad.campaignName}${ad.adGroupName ? ` | Ad set/group: ${ad.adGroupName}` : ""}`,
    `Goal metric: ${GOALS[ad.goal].label} = ${goalValue(ad, cur)}`,
  ];
  if (ad.adCount > 1) lines.push(`Ran as ${ad.adCount} ads (metrics combined)`);
  if (ad.headline) lines.push(`Headline: ${ad.headline}`);
  if (ad.body) lines.push(`Copy: ${ad.body.replace(/\s+/g, " ").slice(0, 600)}`);
  if (ad.cta) lines.push(`CTA: ${ad.cta}`);
  if (ad.videoDuration) lines.push(`Video length: ${ad.videoDuration}s`);
  lines.push(
    `Spend ${fmt.money(ad.spend, cur)} | Impr ${fmt.int(ad.impressions)} | CPM ${fmt.money(ad.cpm)} | CTR ${fmt.pct(ad.ctr)} | CPC ${fmt.money(ad.cpc)} | LPV ${fmt.int(ad.landingPageViews)} | CPLV ${fmt.money(ad.cplv)} | Conv ${fmt.int(ad.conversions)} | CPA ${fmt.money(ad.cpa)} | ROAS ${fmt.x(ad.roas)}` +
      (ad.format === "video" ? ` | Hook ${fmt.pct(ad.hookRate)} | Hold ${fmt.pct(ad.holdRate)} | CPV ${fmt.money(ad.cpv)}` : "")
  );
  return lines.join("\n");
}

async function fetchImage(url) {
  if (!url || !/^https?:\/\//.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    if (!IMAGE_TYPES.has(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_IMAGE_BYTES) return null;
    return { media_type: type, data: buf.toString("base64") };
  } catch {
    return null;
  }
}

// Media for one creative: frames for top videos, else one compressed image.
async function mediaFor(ad, { frames }) {
  if (frames && ad.format === "video" && ad.playableVideoUrl) {
    try {
      const v = await videoFrames(ad.playableVideoUrl, FRAMES_PER_VIDEO);
      return { frames: v.frames, duration: v.duration };
    } catch {
      // Expired link: one retry with a fresh one, else fall back to the cover.
      try {
        const fresh = ad.refreshVideoUrl ? await ad.refreshVideoUrl() : null;
        if (fresh && fresh !== ad.playableVideoUrl) {
          const v = await videoFrames(fresh, FRAMES_PER_VIDEO);
          return { frames: v.frames, duration: v.duration };
        }
      } catch {
        /* fall back to the cover */
      }
    }
  }
  const img = (await compressedImage(ad.thumbnailUrl).catch(() => null)) || (await fetchImage(ad.thumbnailUrl));
  return img ? { image: img } : null;
}

async function buildContent(ads, { intro, notes, closing }) {
  // Images for the first (highest-spend) creatives only, to bound request size;
  // frames for the top few videos.
  let videosLeft = VIDEO_CREATIVES;
  const plan = ads.map((a, i) => {
    const frames = a.format === "video" && a.playableVideoUrl && videosLeft-- > 0;
    return i < MAX_IMAGES || frames ? { frames } : null;
  });
  const media = [];
  for (let i = 0; i < ads.length; i += 4) {
    media.push(...(await Promise.all(ads.slice(i, i + 4).map((a, j) => (plan[i + j] ? mediaFor(a, plan[i + j]) : null)))));
  }
  const content = [
    {
      type: "text",
      text: `${intro}\n\nBenchmarks for this set:\n${benchmarks(ads)}\n\n` + (notes ? `Context from the team:\n${notes}\n\n` : "") + `Each creative follows: its image or, for the top videos, frames from through the video in order, then its details.`,
    },
  ];
  let imageCount = 0;
  ads.forEach((ad, i) => {
    const m = media[i];
    if (m?.frames) {
      m.frames.forEach((f, k) => {
        content.push({ type: "text", text: `[#${i + 1}] frame ${k + 1} of ${m.frames.length} at ${f.at}s of ${m.duration}s:` });
        content.push({ type: "image", source: { type: "base64", media_type: f.media_type, data: f.data } });
      });
      imageCount += m.frames.length;
    } else if (m?.image) {
      content.push({ type: "image", source: { type: "base64", ...m.image } });
      imageCount++;
    }
    content.push({ type: "text", text: describeAd(ad, i + 1) + (m ? "" : "\n(No image available for this creative.)") });
  });
  content.push({ type: "text", text: closing });
  return { content, imageCount };
}

async function stream(system, content, { onText, signal }) {
  const s = getClient().beta.messages.stream(
    {
      model: MODEL,
      max_tokens: 64000,
      // Thinking is adaptive on this model; effort controls depth.
      thinking: { type: "adaptive" },
      output_config: { effort: EFFORT },
      // If a safety classifier declines, retry on a fallback model server-side.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages: [{ role: "user", content }],
    },
    { signal }
  );
  s.on("text", (delta) => onText(delta));
  const message = await s.finalMessage();
  if (message.stop_reason === "refusal") {
    onText("\n\n> The analysis was declined by the model's safety system. Try removing the team notes or selecting different creatives.");
  } else if (message.stop_reason === "max_tokens") {
    onText("\n\n> The report hit the output limit and was cut short. Try analysing fewer creatives.");
  }
  return message;
}

export async function analyzeCreatives(ads, { notes, onText, signal, market }) {
  const where = market ? `in ${MARKET_NAMES[market] || market}` : "across markets";
  const cur = [...new Set(ads.map((a) => a.currency).filter(Boolean))];
  const { content, imageCount } = await buildContent(ads, {
    intro: `Here are ${ads.length} ad creatives that ran ${where}, ordered by spend (highest first).` +
      (market ? ` Write for this market: its audience, language and culture. Money is in ${cur.join(", ") || "the account currency"}.` : " Where markets differ, say so."),
    notes,
    closing: "Write the creative strategy report now, following the structure in your instructions.",
  });
  const message = await stream(STRATEGY_PROMPT, content, { onText, signal });
  return { model: message.model, imageCount };
}

export async function analyzeTest(test, results, variantAds, { notes, onText, signal }) {
  const stats = [
    `Test: ${test.name}`,
    `Variable tested: ${test.variable}`,
    `Hypothesis: ${test.hypothesis || "(none given)"}`,
    `Goal metric: ${GOALS[results.goal].label}`,
    `Dates: ${test.startDate} to ${test.endDate} (day ${results.elapsedDays} of ${results.totalDays})`,
    `Market(s): ${[...new Set(variantAds.map((a) => MARKET_NAMES[a.market] || a.market))].join(", ")}`,
    `Leader: ${results.leader ? `Variant ${results.leader}` : "none yet"}${results.gap != null ? `, ${(results.gap * 100).toFixed(1)}% better on ${GOALS[results.goal].label}` : ""}`,
    results.confidence != null
      ? `Confidence the leader is really better: ${(results.confidence * 100).toFixed(1)}% (two-proportion test on ${results.rateLabel}; 95% is the bar)`
      : `No significance test for this goal metric.`,
    results.daysMore ? `Estimated days more to reach 95% at current pace: ${results.daysMore}` : "",
  ].filter(Boolean).join("\n");
  const { content, imageCount } = await buildContent(variantAds, {
    intro: `Read this creative test.\n\n${stats}`,
    notes,
    closing: "Write the test read-out now, following the structure in your instructions.",
  });
  const message = await stream(TEST_PROMPT, content, { onText, signal });
  return { model: message.model, imageCount };
}
