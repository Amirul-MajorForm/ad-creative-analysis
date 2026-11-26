// Renders ROAST results: single scores, batches and comparisons.
import { esc, fmt, mval, shortName, tipAttr, METRICS, GOAL_LABEL, platformBadge, icon } from "./util.js";

const DIMS = [
  ["hook_strength", "Hook strength", 1],
  ["emotional_pull", "Emotional pull", 1],
  ["brand_linkage", "Brand linkage", 1],
  ["message_clarity", "Message clarity", 2],
  ["audience_fit", "Audience fit", 2],
  ["cta_logic", "CTA logic", 2],
];
const dimLabel = (key, isVideo) => (key === "hook_strength" && isVideo ? "Hook / opening frame" : DIMS.find((d) => d[0] === key)[1]);
export const band = (v) => (v == null ? "" : v >= 8 ? "good" : v >= 5 ? "warn" : "bad");
const bandText = (v) => (v >= 8 ? "Strong" : v >= 5 ? "Needs attention" : "Critical issue");
const one = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export const roastPill = (score) =>
  score == null ? "" : `<span class="pill pill-roast-${band(score)}" title="ROAST score: ${bandText(score)}">ROAST ${one(score)}</span>`;

function weightsNote(ctx, w) {
  return `Weighted ${Math.round(w[0] * 100)}% Creative Power, ${Math.round(w[1] * 100)}% Message Mechanics${ctx.objective ? ` for a ${esc(ctx.objective.toLowerCase())} objective` : " (no objective set)"}.`;
}

function bar(score) {
  return `<span class="rbar" aria-hidden="true"><span class="rbar-fill ${band(score)}" style="width:${score * 10}%"></span></span>`;
}

function creativeHead(c, extra = "") {
  return `<div class="roast-creative">
    ${c.thumbnailUrl ? `<img src="${esc(c.thumbnailUrl)}" alt="" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}
    <div style="min-width:0">
      <div class="chips">${platformBadge(c.platform, c.platformLabel)}<span class="badge badge-soft">${esc(c.format)}</span>${c.market ? `<span class="badge badge-soft">${esc(c.market)}</span>` : ""}${extra}</div>
      <div class="roast-name" title="${esc(c.name)}">${esc(shortName(c.name))}</div>
    </div>
  </div>`;
}

function actuals(c) {
  const m = c.metrics || {};
  if (!m.spend && m.spend !== 0) return "";
  const goal = c.goal;
  return `<div class="roast-actuals">
    <span class="label">How it actually performed</span>
    <div class="metrics" style="grid-template-columns:repeat(4,minmax(0,1fr))">
      <div class="metric goal"><span class="l">${GOAL_LABEL[goal] || "Goal"}</span><span class="v">${mval(goal, m.goalValue, c.currency)}</span></div>
      <div class="metric"><span class="l">Spend</span><span class="v">${mval("spend", m.spend, c.currency, { compact: true })}</span></div>
      <div class="metric"><span class="l">CTR</span><span class="v">${fmt.pct(m.ctr)}</span></div>
      <div class="metric" ${tipAttr(c.format === "video" ? METRICS.hookRate.tip : METRICS.cpm.tip)}><span class="l">${c.format === "video" ? "Hook" : "CPM"}</span><span class="v">${c.format === "video" ? fmt.pct(m.hookRate, 1) : mval("cpm", m.cpm, c.currency)}</span></div>
    </div>
    <span class="note">ROAST predicts from the creative alone; these are its real results in the date range.</span>
  </div>`;
}

function quadrant(q) {
  // 1-10 scale, high from 7. Plot area 200x200 with a 7-point divider.
  const pos = (v) => 10 + ((v - 1) / 9) * 180;
  const split = pos(7);
  const x = pos(q.x_score);
  const y = 200 - pos(q.y_score);
  return `<figure class="quad">
    <svg viewBox="0 0 200 200" role="img" aria-label="Quadrant: ${esc(q.quadrant_name)}, hook ${q.x_score}, emotional pull ${q.y_score}">
      <rect x="0" y="0" width="${split}" height="${200 - split}" class="q-emo"/>
      <rect x="${split}" y="0" width="${200 - split}" height="${200 - split}" class="q-high"/>
      <rect x="0" y="${200 - split}" width="${split}" height="${split}" class="q-low"/>
      <rect x="${split}" y="${200 - split}" width="${200 - split}" height="${split}" class="q-msg"/>
      <line x1="${split}" y1="0" x2="${split}" y2="200" class="q-div"/>
      <line x1="0" y1="${200 - split}" x2="200" y2="${200 - split}" class="q-div"/>
      <text x="${split + 4}" y="12" class="q-lab">HIGH IMPACT</text>
      <text x="4" y="12" class="q-lab">EMOTIONALLY RICH</text>
      <text x="${split + 4}" y="196" class="q-lab">STRONG MSG</text>
      <text x="4" y="196" class="q-lab">NEEDS WORK</text>
      <circle cx="${x}" cy="${y}" r="7" class="q-dot"/>
    </svg>
    <figcaption><b>${esc(q.quadrant_name)}</b><span class="note">${esc(q.quadrant_implication || "")}</span><span class="note">Across: hook strength. Up: emotional pull. High from 7. Quadrants: High Impact (top right), Emotionally Rich Low Clarity (top left), Strong Message Low Emotion (bottom right), Needs Work (bottom left).</span></figcaption>
  </figure>`;
}

function single(item, c, ctx) {
  const isVideo = c.format === "video";
  const layer = (L, keys) => `<div class="roast-layer">
      <div class="roast-layer-head"><span class="label">${esc(L.label)}</span><span class="roast-layer-score ${band(L.score)}">${one(L.score)}</span></div>
      ${keys
        .map((k) => `<div class="roast-dim"><span>${esc(dimLabel(k, isVideo))}</span>${bar(L[k])}<b class="${band(L[k])}">${L[k]}</b></div>`)
        .join("")}
    </div>`;
  const r = item.recommendations;
  return `<article class="roast-item">
    ${creativeHead(c, item.frames ? `<span class="badge badge-soft">${item.frames} frames</span>` : "")}
    ${item.mediaNote ? `<p class="note">${esc(item.mediaNote)}</p>` : ""}
    <div class="roast-top">
      <div class="roast-score ${band(item.roast_score)}"><span class="big">${one(item.roast_score)}</span><span class="label">ROAST score</span><span class="note">${bandText(item.roast_score)}</span></div>
      <div style="display:flex;flex-direction:column;gap:6px;min-width:0">
        <p class="roast-verdict">${esc(item.roast_verdict)}</p>
        <span class="note">${weightsNote(ctx, item.weights)}</span>
      </div>
    </div>
    ${item.focus_response ? `<div class="hypo"><span class="label">Your question</span><span>${esc(item.focus_response)}</span></div>` : ""}
    <div class="two-col">${layer(item.layer1, ["hook_strength", "emotional_pull", "brand_linkage"])}${layer(item.layer2, ["message_clarity", "audience_fit", "cta_logic"])}</div>
    ${item.diagnosis.length ? `<section class="roast-section"><span class="label">Diagnosis</span>${item.diagnosis
      .map((d) => `<div class="diag edge-${band(d.score)}"><div class="diag-head"><span class="muted">${esc(d.layer)}</span><b>${esc(d.key === "hook_strength" && isVideo ? "Hook / opening frame" : d.dimension)}</b><span class="pill pill-roast-${band(d.score)}">${d.score}</span></div><p>${esc(d.issue)}</p></div>`)
      .join("")}</section>` : `<p class="note">Every dimension scored 8 or more, so there's no diagnosis.</p>`}
    ${quadrant(item.quadrant)}
    <section class="roast-section"><span class="label">Rewrites</span>
      <div class="recs">${r.headlines
        .map((h) => `<div class="rec"><span class="pill pill-accent">${esc(h.strategy)}</span><b>${esc(h.headline)}</b><span class="note">${esc(h.rationale)}</span></div>`)
        .join("")}</div>
      <div class="two-col">
        <div class="rec"><span class="pill pill-info">CTA</span><b>${esc(r.cta.text)}</b><span class="note">${esc(r.cta.rationale)}</span></div>
        <div class="rec"><span class="pill pill-test">Visual direction</span><span>${esc(r.visual.text)}</span></div>
      </div>
    </section>
    ${actuals(c)}
  </article>`;
}

function compare(res, creatives, ctx) {
  const cmp = res.compare;
  const winner = creatives[cmp.creatives.findIndex((x) => x.label === cmp.winner)] || creatives[0];
  const rows = [
    ...DIMS.map(([k, label]) => [k, label]),
  ];
  const best = (vals) => Math.max(...vals);
  const cell = (v, top) => `<td class="${top ? "good" : ""}">${one(v)}</td>`;
  return `<article class="roast-item">
    <div class="callout edge-good">
      <span class="label">Winner</span>
      <span class="big">${esc(cmp.winner)}: ${esc(shortName(winner.name))}</span>
      <p>${esc(cmp.winner_summary)}</p>
      ${cmp.modelWinner && cmp.modelWinner !== cmp.winner ? `<p class="note">Claude leaned towards ${esc(cmp.modelWinner)}; on the funnel-weighted ROAST score ${esc(cmp.winner)} leads. Read the summary with that in mind.</p>` : ""}
    </div>
    ${cmp.focus_response ? `<div class="hypo"><span class="label">Your question</span><span>${esc(cmp.focus_response)}</span></div>` : ""}
    <div class="two-col">
      <div class="rec"><span class="label">Which to run</span><span>${esc(cmp.recommendation)}</span></div>
      <div class="rec"><span class="label">Blend for the next iteration</span><span>${esc(cmp.blend_recommendation)}</span></div>
    </div>
    <div class="table-wrap" style="max-height:none">
      <table class="data roast-table">
        <thead><tr><th class="name" scope="col">Dimension</th>${cmp.creatives.map((x, i) => `<th scope="col">${esc(x.label)}</th>`).join("")}</tr></thead>
        <tbody>
          <tr><th class="name" scope="row"></th>${creatives.map((c) => `<td>${c.thumbnailUrl ? `<img src="${esc(c.thumbnailUrl)}" alt="" referrerpolicy="no-referrer" style="width:56px;height:56px;object-fit:cover;border-radius:8px">` : ""}<div class="note" style="white-space:normal;max-width:140px;margin-left:auto">${esc(shortName(c.name))}</div></td>`).join("")}</tr>
          ${rows
            .map(([k, label]) => {
              const vals = cmp.creatives.map((x) => x.scores[k]);
              return `<tr><th class="name" scope="row">${esc(k === "hook_strength" && creatives.some((c) => c.format === "video") ? "Hook / opening frame" : label)}</th>${vals.map((v) => cell(v, v === best(vals))).join("")}</tr>`;
            })
            .join("")}
          <tr><th class="name" scope="row">Creative Power</th>${cmp.creatives.map((x) => cell(x.layer1, x.layer1 === best(cmp.creatives.map((y) => y.layer1)))).join("")}</tr>
          <tr><th class="name" scope="row">Message Mechanics</th>${cmp.creatives.map((x) => cell(x.layer2, x.layer2 === best(cmp.creatives.map((y) => y.layer2)))).join("")}</tr>
        </tbody>
        <tfoot><tr><th class="name" scope="row">ROAST score</th>${cmp.creatives.map((x) => `<td><span class="pill pill-roast-${band(x.overall_score)}">${one(x.overall_score)}</span></td>`).join("")}</tr></tfoot>
      </table>
    </div>
    <span class="note">${weightsNote(ctx, cmp.weights)} Green marks the best score in each row.</span>
    <div class="variants">${cmp.creatives
      .map((x, i) => `<div class="variant ${x.label === cmp.winner ? "leading" : ""}">
        ${creativeHead(creatives[i], `<span class="badge badge-soft">${esc(x.label)}</span>`)}
        ${x.mediaNote ? `<p class="note">${esc(x.mediaNote)}</p>` : ""}
        <span class="label">Strengths</span><ul class="tight">${x.unique_strengths.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
        <span class="label">Key weakness</span><p style="margin:0;font-size:13px">${esc(x.key_weakness)}</p>
        ${actuals(creatives[i])}
      </div>`)
      .join("")}</div>
  </article>`;
}

export function renderRoast(res) {
  if (!res) return "";
  const ctx = res.context || {};
  const ctxLine = [ctx.objective && `Objective: ${ctx.objective}`, ctx.market && `Market: ${ctx.market}`, ctx.audience && `Audience: ${ctx.audience}`, ctx.brand && `Brand: ${ctx.brand}`]
    .filter(Boolean)
    .map(esc)
    .join(" · ");
  const body = res.mode === "compare" ? compare(res, res.creatives, ctx) : res.items.map((it, i) => single(it, res.creatives[i], ctx)).join("");
  return `<div class="roast">${res.sample ? `<p class="note"><span class="pill pill-neutral">Sample</span> ${esc(res.note || "Sample analysis for the demo brand.")}</p>` : ""}${ctxLine ? `<p class="note">${ctxLine}</p>` : ""}${body}</div>`;
}

export { icon };
