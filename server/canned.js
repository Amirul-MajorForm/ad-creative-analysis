// Pre-written Claude results for the demo brand (Brightleaf), so the demo
// shows ROAST, strategy analysis and test reads instantly, with no Claude
// calls and no cost. ROAST scores and wording are fixed per creative concept;
// strategy reports and test reads are filled in with the demo numbers on
// screen, so they always agree with what the viewer sees.
import { CONCEPTS, conceptById, DEMO_BRAND } from "./demo.js";
import { scoreLayers, quadrantFor, weightsFor, DIMENSIONS } from "./roast.js";
import { GOALS, MARKET_NAMES } from "./classify.js";

const SAMPLE_NOTE = "Sample analysis for the demo brand, prepared in advance.";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Streams text into a job in small pieces so it reads like a live run.
async function typeOut(job, text, chunk = 48, delay = 45) {
  for (let i = 0; i < text.length; i += chunk) {
    if (job.controller.signal.aborted) throw new Error("Stopped");
    job.append(text.slice(i, i + chunk));
    await sleep(delay);
  }
}

// ---------- ROAST, per concept ----------
// s: hook, emotion, brand, clarity, fit, cta. d: diagnosis for each dimension at 7 or below.
const R = {
  ugc: {
    s: [8, 8, 6, 7, 8, 6],
    verdict: "A natural, relatable opener that earns attention, but Brightleaf only becomes clear in the last few seconds.",
    quad: "Likely to stop the scroll and build warmth; conversion depends on making the brand and the reason to buy land sooner.",
    d: {
      brand_linkage: "The carton appears late and only briefly, so viewers remember the creator, not Brightleaf. Put the pack in hand in the first three seconds and have the creator say the name once.",
      message_clarity: "Viewers come away with 'it's nice in coffee', but not why this oat drink rather than any other. One concrete claim, such as 'froths like dairy milk', would make the point easy to repeat.",
      cta_logic: "It ends on a generic 'Shop now' with no reason to act today. Social proof is present through the creator; the one addition that would most help is a low-risk first step, such as a trial pack or money-back line.",
    },
    h: ["Café-style froth at home, every morning", "Tired of oat milk that won't froth?", "The one swap that fixed my morning coffee"],
    cta: ["Try it in your coffee this week", "A small, specific step matches a habit-forming product."],
    visual: "Open on the pour into a latte with the carton in the creator's hand and their face in frame in the first second; add a caption 'froths like dairy' on screen.",
  },
  offer: {
    s: [7, 4, 7, 9, 6, 9],
    verdict: "Crystal clear offer that converts warm audiences, but gives a cold viewer no reason to care about the product.",
    quad: "Strong for retargeting and promotions; on cold audiences it will attract deal seekers rather than new fans.",
    d: {
      hook_strength: "The big '20% OFF' badge catches the eye, but discount-led hooks pull in bargain hunters. On cold audiences, lead with the product benefit and let the offer close.",
      emotional_pull: "Nothing here makes the viewer feel anything about Brightleaf: no taste, moment or person. A single appetising shot of the drink in use would add desire without hurting clarity.",
      audience_fit: "The copy speaks to Product Aware and Most Aware buyers who already know the brand. For cold audiences (Problem Aware), it skips the 'why switch' step entirely.",
    },
    h: ["Your first carton, 20% off", "Still paying café prices for oat lattes?", "Why 10,000 people switched this year"],
    cta: ["Claim 20% off", "Names the benefit and the action in three words."],
    visual: "Keep the offer badge but replace the flat background with a close-up of a frothy latte, carton beside it, so the discount sits on top of desire.",
  },
  founder: {
    s: [5, 8, 8, 6, 6, 5],
    verdict: "Warm and credible, but the first three seconds are too slow for a feed: the story starts before anyone is hooked.",
    quad: "Builds trust with people who stay, but most viewers will scroll past before the story pays off.",
    d: {
      hook_strength: "It opens on a slow establishing shot of the founder, and nothing in the first seconds gives a reason to stay. Start with the most surprising line of the story, then rewind.",
      message_clarity: "After 45 seconds the viewer knows the founder's journey but not what to buy or why it's better. The product benefit needs to be said plainly, once, in the middle.",
      audience_fit: "Founder stories suit Product Aware viewers who already like the brand. As a prospecting ad it talks about the brand rather than the viewer's problem.",
      cta_logic: "The video ends on the story with no clear next step. Authority is present (the founder); a specific, low-commitment CTA would turn goodwill into action.",
    },
    h: ["One kitchen, one recipe, now in 2,000 homes", "Why we couldn't find an oat milk we liked", "The recipe we almost threw away"],
    cta: ["Taste the original recipe", "Ties the action to the story's payoff."],
    visual: "Cut a 15-second version that opens on the founder pouring the first batch with the line 'We almost threw this recipe away', product in frame by second two.",
  },
  product: {
    s: [4, 3, 8, 7, 4, 6],
    verdict: "Clean and on-brand, but it blends into the feed and talks about the brand rather than the buyer.",
    quad: "Recognisable but forgettable: it will need heavy frequency to do any work.",
    d: {
      hook_strength: "A product on a white background looks like a catalogue image and gives the eye nothing to stop on. Show the product in use or add a bold, specific claim.",
      emotional_pull: "There is no moment, person or taste cue, so there's nothing to feel. Even a hand holding the carton over a steaming cup would add warmth.",
      message_clarity: "'Clean ingredients' is clear but generic; every brand says it. Naming one ingredient you leave out would make it concrete.",
      audience_fit: "The language is the brand talking about itself. Buyers describe their problem as 'oat milk that splits in coffee' or 'too many additives', not 'clean ingredients'.",
      cta_logic: "'Shop now' is fine for warm audiences but asks a lot of cold ones. No trust signals are present; a review count or rating would most improve the ask.",
    },
    h: ["Three ingredients. That's the whole list.", "Can't pronounce what's in your oat milk?", "What's really in your carton?"],
    cta: ["See the full ingredient list", "A lower-commitment step suits a cold viewer checking claims."],
    visual: "Turn the carton so the short ingredient list faces camera, with a hand holding it over a coffee cup and a 4.8-star rating in the corner.",
  },
  unboxing: {
    s: [7, 6, 7, 6, 7, 6],
    verdict: "Fast and native to the platform; the unboxing moment works, but nothing tells the viewer what makes the product different.",
    quad: "Good at holding attention for a few seconds; it needs a reason to buy before the viewer moves on.",
    d: {
      hook_strength: "The box opening is a familiar, satisfying hook, but many brands use it. A surprising first line over the opening would make it yours.",
      emotional_pull: "The excitement belongs to the unboxing, not to the drink. A first-sip reaction at the end would connect the feeling to the product.",
      brand_linkage: "The logo is visible but the moment isn't distinctive; swap in another brand's box and it would play the same.",
      message_clarity: "The viewer sees a delivery but not the benefit. One line on screen, such as 'barista oat that actually froths', fixes this.",
      cta_logic: "It ends without a clear ask. A free delivery or first-order line would give a reason to act now.",
    },
    h: ["Your café oat milk, delivered", "Running out of oat milk again?", "What's in the box that baristas use"],
    cta: ["Get your first box", "Continues the unboxing story into the viewer's own order."],
    visual: "Add a first-sip reaction shot after the box opens, with 'froths like dairy' on screen and the carton held to camera.",
  },
  carousel: {
    s: [5, 5, 7, 8, 7, 8],
    verdict: "Useful for warm shoppers comparing options; the first card needs a stronger reason to swipe.",
    quad: "Works lower in the funnel; too passive to win attention on cold audiences.",
    d: {
      hook_strength: "The first card is a product shot like the others, so there's no reason to swipe. Lead with the bestseller's strongest claim or a customer number.",
      emotional_pull: "Five product shots in a row feel like a catalogue. One lifestyle card would break the pattern and add warmth.",
      brand_linkage: "Branding is consistent, but the cards could belong to any drinks brand. A consistent colour band or the leaf mark on every card would help.",
      audience_fit: "Ranking 'bestsellers' suits people already shopping. For newer audiences, frame the cards around needs, such as 'best for coffee'.",
    },
    h: ["The 5 our customers reorder most", "Not sure which oat drink to try first?", "Number 1 surprised us too"],
    cta: ["Find your favourite", "Fits a browsing mindset better than 'Shop now'."],
    visual: "Make card 1 a bold '10,000 customers picked these' title card in brand green, then one product per card with a single benefit line each.",
  },
  recipe: {
    s: [6, 6, 4, 5, 6, 4],
    verdict: "Saveable content, weak ad: the recipe is the hero and the product is an extra.",
    quad: "Earns saves and watch time, but little memory of the brand or reason to buy.",
    d: {
      hook_strength: "'3 ingredients, 5 minutes' is a decent promise, but recipe hooks are everywhere. Showing the finished drink first would make the payoff clear.",
      emotional_pull: "The tone is practical rather than indulgent. Slower, closer shots of the finished drink would make people want it.",
      brand_linkage: "Brightleaf is one ingredient among three and appears for a moment. Viewers will remember the recipe, not the brand that made it.",
      message_clarity: "It's clear how to make the drink, not why Brightleaf is needed for it. Show the froth difference the product makes.",
      audience_fit: "Talks to Unaware viewers looking for content, which is fine for reach, but nothing moves them towards Problem or Solution Aware.",
      cta_logic: "'Save this' is the implied action, not buying. No trust signals are present; a line like 'the oat milk baristas use' would add authority.",
    },
    h: ["The iced oat latte that actually froths", "Why your homemade iced latte tastes flat", "The 3rd ingredient makes all the difference"],
    cta: ["Get the oat milk in this recipe", "Turns a save into a product step."],
    visual: "Open on the finished iced latte with a thick foam layer, then rewind to the three ingredients with the Brightleaf carton labelled on screen.",
  },
  quote: {
    s: [4, 6, 5, 6, 7, 6],
    verdict: "Real social proof in a format people scroll past: the quote card reads as text, not as a person.",
    quad: "Credible but easy to ignore; it needs a face or a product to stop the scroll.",
    d: {
      hook_strength: "A text-only quote card looks like a graphic, not an ad worth stopping for. A photo of the reviewer or their kids with the drink would do the stopping.",
      emotional_pull: "The quote is warm ('my kids ask for it'), but there's nothing to see. A real family moment would make the feeling land.",
      brand_linkage: "The product doesn't appear, so the quote could be for anything. Put the carton in the frame.",
      message_clarity: "We learn kids like it, but not what it is or why. Adding 'oat drink with no added sugar' would complete the message.",
      audience_fit: "Speaks well to parents, but the line 'the only one my kids ask for' assumes the viewer is already comparing brands (Solution Aware).",
      cta_logic: "Social proof is present (verified buyer, stars); missing is a reason to try now. A family-size offer would fit the audience.",
    },
    h: ["The oat drink kids actually ask for", "Kids won't drink plant milk?", "What Sarah's kids ask for every morning"],
    cta: ["Try the family pack", "Matches the parent audience the quote speaks to."],
    visual: "Show a parent pouring Brightleaf for a child at breakfast with the quote as a short caption and the five stars beside it.",
  },
  compare: {
    s: [9, 7, 8, 9, 8, 7],
    verdict: "The side-by-side proves the claim in two seconds; this is the clearest argument in the account.",
    quad: "Stops the scroll and makes the point fast; the strongest base for new variations.",
    d: {
      emotional_pull: "The comparison is persuasive but clinical. A short reaction shot at the end, someone tasting the winner, would add the feeling.",
      cta_logic: "The ask comes after the proof but is generic. Evidence is strong (a visible demonstration); a guarantee would make the step feel safe.",
    },
    h: ["See why baristas switched", "Does your oat milk split in coffee?", "Watch what happens at 60 degrees"],
    cta: ["Try it in your coffee", "Builds directly on the proof just shown."],
    visual: "Keep the split screen and add a 1-second taste reaction at the end, carton raised to camera with 'Try it in your coffee' on screen.",
  },
  picnic: {
    s: [5, 7, 6, 4, 5, 5],
    verdict: "Pleasant mood, unclear point: a viewer would remember the picnic, not the product.",
    quad: "Builds a nice feeling, but it won't drive action and may not be linked to Brightleaf.",
    d: {
      hook_strength: "A calm lifestyle scene is easy to scroll past; nothing in it asks for attention. A bold claim or movement would help.",
      brand_linkage: "The carton is small in the frame and the scene could suit any brand.",
      message_clarity: "'Made for slow weekends' doesn't say what the product is or why it's better. Viewers can't state the offer.",
      audience_fit: "Aspirational language with no problem to solve. It speaks to nobody in particular, so it lands with nobody in particular.",
      cta_logic: "'Shop now' feels abrupt after a mood image. No trust signals; a rating would help.",
    },
    h: ["Your weekend coffee, made better", "Weekend latte at home that tastes flat?", "The picnic upgrade nobody talks about"],
    cta: ["Bring it to your next weekend", "Matches the relaxed mood rather than fighting it."],
    visual: "Bring the carton to the front of the frame and pour into a cup in the scene, with one line naming the benefit.",
  },
  taste: {
    s: [8, 7, 7, 7, 8, 6],
    verdict: "A built-in question in the first second keeps people watching; the reveal needs a clearer next step.",
    quad: "Strong attention and engagement; a better ending would turn it into a converter.",
    d: {
      emotional_pull: "The game is fun, but the creator's reaction to the reveal is quick. Hold on the surprise a beat longer.",
      brand_linkage: "The brand is only shown at the reveal. Showing the carton at the start (hidden label) would build anticipation.",
      message_clarity: "Viewers learn it tastes like regular milk, but not what that means for them. Add 'creamy in coffee, no dairy'.",
      cta_logic: "No ask after the reveal. Social proof is implicit; a 'try the taste test yourself' offer would make the next step natural.",
    },
    h: ["Can you taste the difference? Most can't.", "Think oat milk tastes like cardboard?", "We swapped her milk and she didn't notice"],
    cta: ["Take the taste test", "Invites the viewer into the same game."],
    visual: "Show two unlabelled cups in the first second with 'Which one is oat?' on screen, and end on the carton reveal with the CTA.",
  },
  shipping: {
    s: [6, 3, 6, 8, 5, 8],
    verdict: "Clear logistics message that removes a barrier, but on its own it gives nobody a reason to want the product.",
    quad: "A useful closer for warm audiences, not an attention-winner.",
    d: {
      hook_strength: "Free shipping is a common message and doesn't stop the scroll by itself.",
      emotional_pull: "Nothing to feel: no product moment or person.",
      brand_linkage: "Without the badge the ad could be any online store's.",
      audience_fit: "Speaks only to people ready to buy (Most Aware); everyone else has no reason to care.",
    },
    h: ["Free delivery on your café oat milk", "Out of oat milk again?", "This week only, it comes to you"],
    cta: ["Order free delivery", "Puts the benefit in the button."],
    visual: "Put a latte with the carton in front of the free-shipping badge so the product leads and the offer closes.",
  },
};

const DIM_KEYS = DIMENSIONS.map((d) => d[0]);
const conceptOf = (ad) => ad.demoConcept || CONCEPTS.find((c) => ad.adName?.includes(c.name))?.id || null;

function singleFor(ad, ctx) {
  const id = conceptOf(ad) || "product";
  const r = R[id];
  const raw = Object.fromEntries(DIM_KEYS.map((k, i) => [k, r.s[i]]));
  const layers = scoreLayers(raw, ctx.objective);
  const s = layers.scores;
  return {
    model: "sample",
    sample: true,
    frames: ad.format === "video" ? 6 : 0,
    mediaNote: "",
    roast_score: layers.overall,
    roast_verdict: r.verdict,
    focus_response: ctx.focus ? `On your question ("${ctx.focus}"): ${r.verdict} ${Object.values(r.d)[0] || ""}`.trim() : null,
    weights: layers.weights,
    layer1: { label: "Creative Power", score: layers.l1, hook_strength: s.hook_strength, emotional_pull: s.emotional_pull, brand_linkage: s.brand_linkage },
    layer2: { label: "Message Mechanics", score: layers.l2, message_clarity: s.message_clarity, audience_fit: s.audience_fit, cta_logic: s.cta_logic },
    diagnosis: DIM_KEYS.filter((k) => s[k] <= 7 && r.d[k]).map((k) => {
      const dim = DIMENSIONS.find((x) => x[0] === k);
      return { layer: dim[2] === 1 ? "Creative Power" : "Message Mechanics", dimension: dim[1], key: k, score: s[k], issue: r.d[k] };
    }),
    quadrant: { x_score: s.hook_strength, y_score: s.emotional_pull, quadrant_name: quadrantFor(s.hook_strength, s.emotional_pull), quadrant_implication: r.quad },
    recommendations: {
      headlines: ["Outcome-led", "Pain-point", "Curiosity gap"].map((strategy, i) => ({ strategy, headline: r.h[i], rationale: ["Leads with the result the buyer wants.", "Names the frustration in the buyer's own words.", "Opens a question the ad then answers."][i] })),
      cta: { text: r.cta[0], rationale: r.cta[1] },
      visual: { text: r.visual },
    },
  };
}

const dimName = (k) => DIMENSIONS.find((d) => d[0] === k)[1].toLowerCase();

function compareFor(creatives, ctx) {
  const items = creatives.map((c, i) => {
    const one = singleFor(c, ctx);
    const scores = { ...one.layer1, ...one.layer2 };
    const s = Object.fromEntries(DIM_KEYS.map((k) => [k, scores[k]]));
    return { label: `Creative ${i + 1}`, overall_score: one.roast_score, layer1: one.layer1.score, layer2: one.layer2.score, scores: s, one };
  });
  const dimension_winners = Object.fromEntries(
    DIM_KEYS.map((k) => {
      const best = Math.max(...items.map((x) => x.scores[k]));
      return [k, items.filter((x) => x.scores[k] === best).map((x) => x.label).join(" and ")];
    })
  );
  const sorted = [...items].sort((a, b) => b.overall_score - a.overall_score);
  const [win, second] = sorted;
  const top = (x, n) => [...DIM_KEYS].sort((a, b) => x.scores[b] - x.scores[a]).slice(0, n);
  const low = (x) => [...DIM_KEYS].sort((a, b) => x.scores[a] - x.scores[b])[0];
  const idx = (x) => items.indexOf(x);
  return {
    model: "sample",
    sample: true,
    winner: win.label,
    winner_summary: `${win.label} scores ${win.overall_score} against ${second.overall_score}, led by its ${top(win, 2).map(dimName).join(" and ")}. ${R[conceptOf(creatives[idx(win)]) || "product"].verdict}`,
    recommendation: `Run ${win.label} as the main prospecting creative. Keep ${second.label} for audiences where its ${dimName(top(second, 1)[0])} matters most, such as retargeting.`,
    blend_recommendation: `Take ${win.label}'s ${dimName(top(win, 1)[0])} and fix its weakest area, ${dimName(low(win))}, using what ${second.label} does with ${dimName(top(second, 1)[0])}.`,
    focus_response: ctx.focus ? `On your question ("${ctx.focus}"): ${win.label} answers it best; see its strengths below.` : null,
    weights: weightsFor(ctx.objective),
    creatives: items.map((x, i) => ({
      label: x.label,
      overall_score: x.overall_score,
      layer1: x.layer1,
      layer2: x.layer2,
      scores: x.scores,
      unique_strengths: top(x, 2).map((k) => `Strong ${dimName(k)} (${x.scores[k]}/10)`),
      key_weakness: R[conceptOf(creatives[i]) || "product"].d[low(x)] || `Weakest on ${dimName(low(x))}.`,
      mediaNote: "",
    })),
    dimension_winners,
  };
}

// Same result shape as roast.runRoast.
export async function cannedRoast(creatives, ctx, job) {
  const meta = creatives.map((c, i) => ({
    label: `Creative ${i + 1}`, key: c._key, adKeys: c.adKeys, name: c.adName, platform: c.platform, platformLabel: c.platformLabel,
    format: c.format, thumbnailUrl: c.thumbnailUrl, market: c.market, currency: c.currency, goal: c.goal,
    metrics: { spend: c.spend, impressions: c.impressions, ctr: c.ctr, cpm: c.cpm, cpa: c.cpa, roas: c.roas, cplv: c.cplv, cpv: c.cpv, hookRate: c.hookRate, holdRate: c.holdRate, goalValue: c[c.goal] },
  }));
  for (let i = 0; i < creatives.length; i++) {
    if (creatives[i].format === "video") await typeOut(job, `Reading 6 frames from Creative ${i + 1}…\n`, 80, 350);
    await typeOut(job, `Scoring Creative ${i + 1}…\n`, 80, 500);
  }
  job.result = creatives.length >= 2 && creatives.length <= 3
    ? { mode: "compare", sample: true, note: SAMPLE_NOTE, context: ctx, creatives: meta, compare: compareFor(creatives, ctx) }
    : { mode: "single", sample: true, note: SAMPLE_NOTE, context: ctx, creatives: meta, items: creatives.map((c) => singleFor(c, ctx)) };
  job.append("Done.\n");
  return job.result;
}

// ---------- strategy analysis ----------
const GROUP = { ugc: "creator", taste: "creator", unboxing: "creator", compare: "proof", quote: "proof", offer: "offer", shipping: "offer", founder: "story", product: "brand", picnic: "brand", recipe: "content", carousel: "content" };
const GROUP_TEXT = {
  creator: ["Creator-led video", "Real people reacting to the product in the first second. Hooks are higher and viewers stay longer, because the opening looks like content, not an ad."],
  proof: ["Proof you can see", "Showing the difference (the side-by-side froth test) makes the claim believable in seconds. Social proof in text form works far less well than proof on screen."],
  offer: ["Offer-led statics", "Clear and efficient for people who already know the brand, but weak at creating new demand. Best kept to retargeting."],
  story: ["Founder story", "Builds trust with people who watch to the end, but the slow opening loses most viewers before the payoff."],
  brand: ["Brand and lifestyle imagery", "Pretty but passive. Product shots and mood images blend into the feed and don't give a reason to buy."],
  content: ["Content-style posts", "Recipes and carousels earn saves and swipes, but the product is a supporting player, so the spend does little for sales."],
};

const fmtMoney = (v, cur) => (v == null ? "-" : `${cur ? cur + " " : ""}${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const fmtGoal = (ad) => {
  const v = ad[ad.goal];
  return v == null ? "-" : ad.goal === "roas" ? `${v.toFixed(2)}x` : fmtMoney(v, ad.currency);
};
const median = (xs) => {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

export async function cannedStrategy(ads, { market, notes }, job) {
  // Score each creative against the median of its goal metric (per currency).
  const groups = new Map();
  for (const a of ads) {
    const k = `${a.goal}|${a.currency}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  const scored = [];
  for (const list of groups.values()) {
    const med = median(list.map((a) => a[a.goal]));
    for (const a of list) {
      const v = a[a.goal];
      if (v == null || !med) continue;
      scored.push({ a, score: GOALS[a.goal].lowerIsBetter ? med / v : v / med });
    }
  }
  scored.sort((x, y) => y.score - x.score);
  const num = new Map(ads.map((a, i) => [a, i + 1]));
  const ref = (a) => `[#${num.get(a)}]`;
  const best = scored.slice(0, 3);
  const worst = scored.slice(-2).reverse();
  const byGroup = {};
  for (const { a, score } of scored) (byGroup[GROUP[conceptOf(a)] || "brand"] ||= []).push({ a, score });
  const groupAvg = Object.entries(byGroup).map(([g, xs]) => [g, xs.reduce((s, x) => s + x.score, 0) / xs.length, xs]).sort((x, y) => y[1] - x[1]);
  const winners = groupAvg.filter(([, avg]) => avg >= 1).slice(0, 2);
  const losers = groupAvg.filter(([, avg]) => avg < 1).slice(-2).reverse();
  const where = market ? MARKET_NAMES[market] || market : "all markets";
  const cur = [...new Set(ads.map((a) => a.currency))];
  const spend = ads.reduce((s, a) => s + a.spend, 0);
  const pct = (score) => `${Math.round(Math.abs(score - 1) * 100)}%`;
  const line = ({ a, score }) => `${ref(a)} ${a.adName.split(/_(?:Prospecting|Retargeting)_/i).pop()}: ${GOALS[a.goal].label} ${fmtGoal(a)}, ${pct(score)} ${score >= 1 ? "better" : "worse"} than similar creatives`;

  const md = `## Summary
- ${where}: ${ads.length} creatives${cur.length === 1 ? ` with ${fmtMoney(spend, cur[0])} of spend` : ""}. ${winners[0] ? `${GROUP_TEXT[winners[0][0]][0]} is the strongest pattern.` : ""}
- Best performer: ${best[0] ? line(best[0]) : "not enough data"}.
- ${losers[0] ? `${GROUP_TEXT[losers[0][0]][0]} is where spend works hardest for the least return.` : "No clear underperforming pattern."}
- Biggest opportunity: move budget from the weakest creatives into new variations of ${best[0] ? ref(best[0].a) : "the top performer"}, keeping its opening and fixing its weakest moment.

## What's winning
${winners.map(([g, , xs]) => `### ${GROUP_TEXT[g][0]}\n${GROUP_TEXT[g][1]}\nEvidence: ${xs.slice(0, 3).map((x) => ref(x.a)).join(", ")}`).join("\n\n") || "No pattern stands out above the median yet."}

Top three on their goal metrics:
${best.map((x) => `- ${line(x)}`).join("\n")}

## What's underperforming
${losers.map(([g, , xs]) => `### ${GROUP_TEXT[g][0]}\n${GROUP_TEXT[g][1]}\nEvidence: ${xs.slice(0, 3).map((x) => ref(x.a)).join(", ")}`).join("\n\n") || "Nothing is clearly underperforming."}

Weakest on their goal metrics:
${worst.map((x) => `- ${line(x)}`).join("\n")}

## Format, hook and copy insights
- Videos that open on a person or a visible demonstration hold attention best; slow openings (the founder story) lose most viewers in the first three seconds.
- Statics work when they carry an offer to warm audiences, and struggle as a first touch.
- Copy that names the buyer's problem ("oat milk that won't froth") beats copy about the brand ("clean ingredients").

## Recommendations
1. **Scale the proof and creator videos** (High impact). They beat the median on their goal metrics. Move budget from the weakest statics into them.
   Measure: goal metric and spend share over the next 14 days.
2. **Recut the founder story to 15 seconds** (Medium). Open on the most surprising line, product in frame by second two.
   Measure: hook rate above the video median.
3. **Keep offer statics to retargeting** (Medium). They convert warm audiences but waste prospecting spend.
   Measure: prospecting CPA after the change.

## Next creatives to brief
### Froth test, creator version
- Format: 9:16 video, 15s
- Hook: two cups side by side, "Which one froths?" on screen
- Visual: creator's hands, carton in frame from the first second
- Copy angle: proof over claims
- CTA: Try it in your coffee
- Tests: does a creator-led demo beat the studio comparison?

### "Two weeks in" diary
- Format: 9:16 video, 20s
- Hook: "Day 1 vs day 14 of switching"
- Visual: quick cuts of the morning routine
- Copy angle: habit and ease
- CTA: Start your two weeks
- Tests: does a progress story beat a single review?

### Ingredient count static
- Format: 1:1 static
- Hook: "3 ingredients. That's the list."
- Visual: carton turned to the ingredient panel over a latte
- Copy angle: simplicity, in the buyer's words
- CTA: See what's inside
- Tests: does a concrete claim beat "clean ingredients"?

### Taste test with families
- Format: 9:16 video, 15s
- Hook: a child guessing which cup is oat
- Visual: kitchen table, real reaction
- Copy angle: kids approve
- CTA: Try the family pack
- Tests: does a family setting lift conversion for parents?

### Café price comparison
- Format: 4:5 static
- Hook: "Your café latte vs ours: same froth, a fifth of the price"
- Visual: two cups and two price tags
- Copy angle: savings
- CTA: Make it at home
- Tests: does a price angle beat taste for cold audiences?

_${SAMPLE_NOTE}${notes ? " Your context notes are not used in the demo." : ""}_
`;
  await typeOut(job, md);
  return { model: "sample" };
}

// ---------- test read ----------
export async function cannedTestRead(test, results, variantAds, job) {
  const lead = results.variants.find((v) => v.label === results.leader);
  const runner = results.variants.find((v) => v.label !== results.leader && v.total);
  const g = GOALS[results.goal].label;
  const show = (v) => (v?.total ? fmtGoal({ ...v.total, goal: results.goal }) : "-");
  const conf = results.confidence != null ? `${Math.round(results.confidence * 100)}%` : null;
  const leadConcept = lead?.total ? R[conceptOf(lead.total)] : null;
  const runConcept = runner?.total ? R[conceptOf(runner.total)] : null;
  const md = `## Verdict
${lead ? `Variant ${lead.label} is ahead on ${g}: ${show(lead)} against ${show(runner)}${results.gap != null ? `, ${Math.round(results.gap * 100)}% better` : ""}. ` : "There's no leader yet. "}${results.conclusive ? `With ${conf} confidence, this is conclusive.` : conf ? `Confidence is ${conf}, short of the 95% bar, so it isn't conclusive yet${results.daysMore ? `; about ${results.daysMore} more days at this pace should settle it` : ""}.` : "There's no significance test for this goal metric, so treat the gap with care."}

## Why it's winning
${leadConcept ? `Variant ${lead.label}: ${leadConcept.verdict}` : ""}
${runConcept ? `Variant ${runner.label}: ${runConcept.verdict}` : ""}
The difference shows in the opening: the leader gives a reason to keep watching in the first seconds, which carries through to clicks and ${g}.

## What to do now
1. ${results.conclusive ? `Move the test budget to Variant ${lead?.label}.` : `Keep both variants running until confidence passes 95%.`}
2. Don't change the variants mid-test; it resets what you're measuring.
3. ${results.conclusive ? `Brief two new variations of Variant ${lead?.label} with different hooks.` : "Check spend is splitting evenly between variants."}

## What to test next
1. **Hook:** the leader's opening against a version that shows the product in the first second. Hypothesis: earlier product shots improve brand recall without hurting hook rate.
2. **CTA:** "Shop now" against a lower-commitment step such as "Try it in your coffee". Hypothesis: a softer ask improves click-through on cold audiences.

_${SAMPLE_NOTE}_
`;
  await typeOut(job, md);
  return { model: "sample" };
}

export { SAMPLE_NOTE, DEMO_BRAND };
