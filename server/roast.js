// ROAST by MajorForm: Rapid Output Assessment & Strategy Tool.
// Two-layer creative scoring (Creative Power + Message Mechanics) with a
// funnel-weighted overall score. Claude scores the six dimensions and writes
// the diagnosis and rewrites; the layer scores, overall score, quadrant and
// comparison winners are computed here so the maths is always consistent.
import Anthropic from "@anthropic-ai/sdk";
import { videoFrames, framesFromUpload, compressedImage } from "./media.js";
import { MARKET_NAMES } from "./classify.js";

const MODEL = process.env.ANALYSIS_MODEL || "claude-opus-5-5";
const EFFORT = process.env.ANALYSIS_EFFORT || "high";
let client;
const anthropic = () => (client ??= new Anthropic());

export const DIMENSIONS = [
  ["hook_strength", "Hook strength", 1],
  ["emotional_pull", "Emotional pull", 1],
  ["brand_linkage", "Brand linkage", 1],
  ["message_clarity", "Message clarity", 2],
  ["audience_fit", "Audience fit", 2],
  ["cta_logic", "CTA logic", 2],
];
const DIM_KEYS = DIMENSIONS.map((d) => d[0]);

export const OBJECTIVES = ["Reach", "Video Views", "Traffic", "Purchase", "Leads", "Installs"];
export function weightsFor(objective) {
  if (objective === "Reach" || objective === "Video Views") return [0.65, 0.35];
  if (objective === "Purchase" || objective === "Leads" || objective === "Installs") return [0.4, 0.6];
  return [0.5, 0.5]; // Traffic, or not set
}
export function objectiveForGoal(goal) {
  return { cpm: "Reach", cpv: "Video Views", cplv: "Traffic", cpc: "Traffic", cpa: "Purchase", roas: "Purchase" }[goal] || "";
}

const SYSTEM = `You are a senior creative strategist at a performance digital marketing agency with deep expertise in consumer psychology, copywriting frameworks, and paid media. You use the ROAST framework, a two-layer scoring system backed by creative effectiveness research.

ROAST scores six dimensions, each an integer from 1 to 10:
Layer 1, Creative Power (predicts long-term effectiveness):
- hook_strength: does the opening frame or first second stop the scroll and create immediate intrigue? For video, judge the opening frames.
- emotional_pull: does the creative make the viewer feel something connected to the brand or product?
- brand_linkage: would someone know who this ad is for without the logo?
Layer 2, Message Mechanics (predicts short-term activation and conversion):
- message_clarity: can a viewer state the core offer in one sentence after seeing this?
- audience_fit: does the language match how the target audience describes their own problem, or does it sound like the brand talking about itself?
- cta_logic: is the next step obvious, motivated, and proportionate to the ask?

Scoring bands: 8 to 10 strong, 5 to 7 needs attention, 1 to 4 critical issue. Use the full range and be honest; most real ads are not 8s.

Diagnosis: include an item only for dimensions scoring 7 or below, each 2 to 3 sentences on what is happening and why it matters.
- In the audience_fit item, name which of Schwartz's five awareness stages the creative targets (Unaware, Problem Aware, Solution Aware, Product Aware, Most Aware) and whether that matches the intended audience.
- In the cta_logic item, name which trust signals are present (social proof, guarantees, authority markers, claim specificity) and the one addition that would most improve the ask.

Recommendations: three rewritten headlines (strategies Outcome-led, Pain-point and Curiosity gap, one each) with a one-sentence rationale each, one CTA with a brief rationale, and one specific visual direction a designer can act on immediately.

For videos you receive frames sampled evenly through the video, in order, with their timestamps. Judge pacing and the opening from them. If you only receive a cover image for a video, say so where it limits a judgement.
Write for the market given: copy, idiom and cultural cues should suit that audience.
Never use em dashes or en dashes anywhere in your output. Respond with JSON only, matching the schema.`;

const scoresSchema = {
  type: "object",
  properties: Object.fromEntries(DIM_KEYS.map((k) => [k, { type: "integer" }])),
  required: DIM_KEYS,
  additionalProperties: false,
};
const recsSchema = {
  type: "object",
  properties: {
    headlines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          strategy: { type: "string", enum: ["Outcome-led", "Pain-point", "Curiosity gap"] },
          headline: { type: "string" },
          rationale: { type: "string" },
        },
        required: ["strategy", "headline", "rationale"],
        additionalProperties: false,
      },
    },
    cta: { type: "object", properties: { text: { type: "string" }, rationale: { type: "string" } }, required: ["text", "rationale"], additionalProperties: false },
    visual: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
  },
  required: ["headlines", "cta", "visual"],
  additionalProperties: false,
};
const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };

const SINGLE_SCHEMA = {
  type: "object",
  properties: {
    roast_verdict: { type: "string" },
    focus_response: nullableString,
    scores: scoresSchema,
    diagnosis: {
      type: "array",
      items: {
        type: "object",
        properties: {
          dimension: { type: "string", enum: DIM_KEYS },
          issue: { type: "string" },
        },
        required: ["dimension", "issue"],
        additionalProperties: false,
      },
    },
    quadrant_implication: { type: "string" },
    recommendations: recsSchema,
  },
  required: ["roast_verdict", "focus_response", "scores", "diagnosis", "quadrant_implication", "recommendations"],
  additionalProperties: false,
};

const COMPARE_SCHEMA = {
  type: "object",
  properties: {
    winner: { type: "string" },
    winner_summary: { type: "string" },
    recommendation: { type: "string" },
    blend_recommendation: { type: "string" },
    focus_response: nullableString,
    creatives: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          scores: scoresSchema,
          unique_strengths: { type: "array", items: { type: "string" } },
          key_weakness: { type: "string" },
        },
        required: ["label", "scores", "unique_strengths", "key_weakness"],
        additionalProperties: false,
      },
    },
  },
  required: ["winner", "winner_summary", "recommendation", "blend_recommendation", "focus_response", "creatives"],
  additionalProperties: false,
};

// ---------- helpers ----------
const clampScore = (n) => Math.min(10, Math.max(1, Math.round(Number(n) || 1)));
const round1 = (n) => Math.round(n * 10) / 10;
const noDashes = (v) =>
  typeof v === "string" ? v.replace(/\s*[—]\s*/g, ", ").replace(/–/g, "-") : Array.isArray(v) ? v.map(noDashes) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, noDashes(x)])) : v;

export function scoreLayers(raw, objective) {
  const s = Object.fromEntries(DIM_KEYS.map((k) => [k, clampScore(raw[k])]));
  // Weight the unrounded layer averages; round only for display.
  const a1 = (s.hook_strength + s.emotional_pull + s.brand_linkage) / 3;
  const a2 = (s.message_clarity + s.audience_fit + s.cta_logic) / 3;
  const [w1, w2] = weightsFor(objective);
  return { scores: s, l1: round1(a1), l2: round1(a2), overall: round1(a1 * w1 + a2 * w2), weights: [w1, w2] };
}

export function quadrantFor(hook, emotion) {
  const hi = (v) => v >= 7;
  if (hi(hook) && hi(emotion)) return "High Impact";
  if (!hi(hook) && hi(emotion)) return "Emotionally Rich Low Clarity";
  if (hi(hook) && !hi(emotion)) return "Strong Message Low Emotion";
  return "Needs Work";
}

// Content blocks for one creative: label, copy, then frames or image.
async function creativeBlocks(c, label, onProgress) {
  const blocks = [];
  let mediaNote = "";
  const isVideo = c.format === "video";
  let frames = null;
  if (isVideo) {
    try {
      if (c.uploadId) frames = await framesFromUpload(c.uploadId, 6);
      else if (c.playableVideoUrl) {
        onProgress?.(`Extracting 6 frames from ${label}…\n`);
        try {
          frames = await videoFrames(c.playableVideoUrl, 6);
        } catch (err) {
          // The link may have expired: get a fresh one from TMR and retry once.
          const fresh = c.refreshVideoUrl ? await c.refreshVideoUrl().catch(() => null) : null;
          if (!fresh || fresh === c.playableVideoUrl) throw err;
          onProgress?.(`Got a fresh video link for ${label}, retrying…\n`);
          frames = await videoFrames(fresh, 6);
        }
      }
    } catch (err) {
      mediaNote = `Video frames unavailable (${err.message}); scoring from the cover image only.`;
    }
    if (!frames && !mediaNote) mediaNote = "No video file available; scoring from the cover image only.";
  }
  const lines = [
    `${label}${isVideo ? " (VIDEO: the hook dimension is the hook / opening frame)" : " (IMAGE)"}`,
    `Platform: ${c.platformLabel}`,
    c.headline ? `Headline: ${c.headline}` : "",
    c.body ? `Primary text / caption: ${c.body.slice(0, 1500)}` : "",
    c.cta ? `CTA button: ${c.cta}` : "",
    c.landingUrl ? `Landing page: ${c.landingUrl}` : "",
    frames ? `Video length: ${frames.duration}s. ${frames.frames.length} frames follow in order.` : "",
    mediaNote,
  ].filter(Boolean);
  blocks.push({ type: "text", text: lines.join("\n") });
  if (frames) {
    frames.frames.forEach((f, i) => {
      blocks.push({ type: "text", text: `${label}, frame ${i + 1} of ${frames.frames.length} at ${f.at}s:` });
      blocks.push({ type: "image", source: { type: "base64", media_type: f.media_type, data: f.data } });
    });
  } else {
    const img = c.thumbnailUrl ? await compressedImage(c.thumbnailUrl).catch(() => null) : null;
    if (img) blocks.push({ type: "image", source: { type: "base64", ...img } });
    else blocks.push({ type: "text", text: `(No image could be loaded for ${label}.)` });
  }
  return { blocks, frameCount: frames?.frames.length || 0, mediaNote };
}

function contextText(ctx) {
  return [
    `Campaign context:`,
    `- Platform(s): ${ctx.platforms.join(", ") || "not set"}`,
    `- Objective: ${ctx.objective || "not set"} (overall score weighting: ${weightsFor(ctx.objective).map((w) => `${Math.round(w * 100)}%`).join(" Creative Power, ")} Message Mechanics)`,
    `- Market: ${MARKET_NAMES[ctx.market] || ctx.market || "not set"}`,
    `- Target audience: ${ctx.audience || "not set"}`,
    `- Brand / product: ${ctx.brand || "not set"}`,
    `- Focus query: ${ctx.focus || "none (set focus_response to null)"}`,
  ].join("\n");
}

async function callClaude(content, schema, signal) {
  const stream = anthropic().beta.messages.stream(
    {
      model: MODEL,
      max_tokens: 32000,
      thinking: { type: "adaptive" },
      output_config: { effort: EFFORT, format: { type: "json_schema", schema } },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [{ role: "user", content }],
    },
    { signal }
  );
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") throw new Error("The model's safety system declined this request.");
  if (message.stop_reason === "max_tokens") throw new Error("The response was cut short. Try fewer creatives.");
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return { json: JSON.parse(text), model: message.model };
}

async function roastOne(c, ctx, label, job) {
  const { blocks, frameCount, mediaNote } = await creativeBlocks(c, label, (t) => job.append(t));
  job.append(`Scoring ${label}…\n`);
  const { json, model } = await callClaude(
    [{ type: "text", text: `${contextText(ctx)}\n\nScore this creative with ROAST.` }, ...blocks],
    SINGLE_SCHEMA,
    job.controller.signal
  );
  const r = noDashes(json);
  const layers = scoreLayers(r.scores, ctx.objective);
  const s = layers.scores;
  return {
    model,
    frames: frameCount,
    mediaNote,
    roast_score: layers.overall,
    roast_verdict: r.roast_verdict,
    focus_response: ctx.focus ? r.focus_response : null,
    weights: layers.weights,
    layer1: { label: "Creative Power", score: layers.l1, hook_strength: s.hook_strength, emotional_pull: s.emotional_pull, brand_linkage: s.brand_linkage },
    layer2: { label: "Message Mechanics", score: layers.l2, message_clarity: s.message_clarity, audience_fit: s.audience_fit, cta_logic: s.cta_logic },
    diagnosis: r.diagnosis
      .filter((d) => s[d.dimension] <= 7)
      .map((d) => {
        const dim = DIMENSIONS.find((x) => x[0] === d.dimension);
        return { layer: dim[2] === 1 ? "Creative Power" : "Message Mechanics", dimension: dim[1], key: d.dimension, score: s[d.dimension], issue: d.issue };
      }),
    quadrant: { x_score: s.hook_strength, y_score: s.emotional_pull, quadrant_name: quadrantFor(s.hook_strength, s.emotional_pull), quadrant_implication: r.quadrant_implication },
    recommendations: r.recommendations,
  };
}

async function roastCompare(creatives, ctx, job) {
  const content = [{ type: "text", text: `${contextText(ctx)}\n\nCompare these ${creatives.length} creatives with ROAST. Label them exactly as given ("Creative 1", "Creative 2"...).` }];
  const notes = [];
  for (let i = 0; i < creatives.length; i++) {
    const { blocks, mediaNote } = await creativeBlocks(creatives[i], `Creative ${i + 1}`, (t) => job.append(t));
    content.push(...blocks);
    notes.push(mediaNote);
  }
  job.append("Comparing…\n");
  const { json, model } = await callClaude(content, COMPARE_SCHEMA, job.controller.signal);
  const r = noDashes(json);
  const items = creatives.map((_, i) => {
    const label = `Creative ${i + 1}`;
    const found = r.creatives.find((x) => x.label === label) || r.creatives[i];
    const layers = scoreLayers(found.scores, ctx.objective);
    return { label, overall_score: layers.overall, layer1: layers.l1, layer2: layers.l2, scores: layers.scores, unique_strengths: found.unique_strengths, key_weakness: found.key_weakness, mediaNote: notes[i] };
  });
  const top = [...items].sort((a, b) => b.overall_score - a.overall_score)[0];
  const dimension_winners = Object.fromEntries(
    DIM_KEYS.map((k) => {
      const best = Math.max(...items.map((x) => x.scores[k]));
      return [k, items.filter((x) => x.scores[k] === best).map((x) => x.label).join(" and ")];
    })
  );
  return {
    model,
    winner: top.label,
    modelWinner: r.winner,
    winner_summary: r.winner_summary,
    recommendation: r.recommendation,
    blend_recommendation: r.blend_recommendation,
    focus_response: ctx.focus ? r.focus_response : null,
    weights: weightsFor(ctx.objective),
    creatives: items,
    dimension_winners,
  };
}

// creatives: ads (with optional uploadId); ctx: { objective, audience, brand, focus, market, platforms }
// 1 creative: single score. 2-3: comparison. 4-5: each scored on its own.
export async function runRoast(creatives, ctx, job) {
  const meta = creatives.map((c, i) => ({
    label: `Creative ${i + 1}`,
    key: c._key,
    adKeys: c.adKeys,
    name: c.adName,
    platform: c.platform,
    platformLabel: c.platformLabel,
    format: c.format,
    thumbnailUrl: c.thumbnailUrl,
    market: c.market,
    currency: c.currency,
    goal: c.goal,
    metrics: { spend: c.spend, impressions: c.impressions, ctr: c.ctr, cpm: c.cpm, cpa: c.cpa, roas: c.roas, cplv: c.cplv, cpv: c.cpv, hookRate: c.hookRate, holdRate: c.holdRate, goalValue: c[c.goal] },
  }));
  if (creatives.length >= 2 && creatives.length <= 3) {
    job.result = { mode: "compare", context: ctx, creatives: meta, compare: await roastCompare(creatives, ctx, job) };
  } else {
    const items = [];
    for (let i = 0; i < creatives.length; i++) {
      if (creatives.length > 1) job.append(`Creative ${i + 1} of ${creatives.length}\n`);
      items.push(await roastOne(creatives[i], ctx, `Creative ${i + 1}`, job));
    }
    job.result = { mode: "single", context: ctx, creatives: meta, items };
  }
  job.append("Done.\n");
  return job.result;
}
