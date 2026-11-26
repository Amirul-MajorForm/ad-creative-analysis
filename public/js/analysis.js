// Claude drawer (Strategy analysis and ROAST), and the saved reports view.
// Work runs as server jobs: minimise the drawer and it keeps going.
import { $, esc, fmt, api, shortName, renderMarkdown, load, save, toast, lowerIsBetter, median, MARKET_NAMES, platformBadge, icon } from "./util.js";
import { state, topbar, href } from "./core.js";
import { track, getJob, onJobsChange, cancel, setDockHidden, setOpenHandler, kindLabel } from "./jobs.js";
import { renderRoast } from "./roastview.js";

let drawer = null; // { client, getCurrent, tab, mode, selected, jobId, testId, testName, uploads }
let unsubscribe = null;

const MODES = [
  ["checked", (n) => `Ticked (${n})`],
  ["top30", () => "Top 30 by spend"],
  ["top15", () => "Top 15"],
  ["topbottom", () => "Top 15 + bottom 10"],
];
const OBJ_FOR_GOAL = { cpm: "Reach", cpv: "Video Views", cplv: "Traffic", cpc: "Traffic", cpa: "Purchase", roas: "Purchase" };

// getCurrent() returns { list, market, currencies } for the creatives on screen.
export function openAnalysis(client, getCurrent, opts = {}) {
  const selected = opts.selected ? new Set(opts.selected) : drawer?.client?.id === client.id ? drawer.selected : new Set();
  drawer = {
    client,
    getCurrent: getCurrent || drawer?.getCurrent || null,
    tab: opts.testId ? "test" : opts.tab || "strategy",
    mode: opts.mode || (selected.size ? "checked" : "top30"),
    selected,
    jobId: opts.jobId || null,
    testId: opts.testId || null,
    testName: opts.testName || "",
    uploads: {},
  };
  mountDrawer();
}

// Open the drawer on an existing job (from the dock).
setOpenHandler((jobId) => {
  const job = getJob(jobId);
  if (!job) return;
  const client = state.clients.find((c) => c.id === job.clientId) || state.client;
  drawer = {
    client,
    getCurrent: drawer?.getCurrent || null,
    tab: job.kind === "roast" ? "roast" : job.kind === "test" ? "test" : "strategy",
    mode: "top30",
    selected: new Set(),
    jobId,
    testName: job.title,
    uploads: {},
    viewOnly: true,
  };
  mountDrawer();
});

function mountDrawer() {
  const root = $("#drawer-root");
  root.innerHTML = `<div class="drawer-scrim" data-minimise></div>
    <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title"></aside>`;
  root.onclick = onClick;
  root.onchange = onChange;
  document.addEventListener("keydown", onKey);
  unsubscribe?.();
  unsubscribe = onJobsChange(() => drawer && paintOutput());
  setDockHidden(true);
  paint();
}

// Minimise: hide the drawer; any running job carries on in the dock.
function minimise() {
  if (!drawer) return;
  const job = drawer.jobId && getJob(drawer.jobId);
  $("#drawer-root").innerHTML = "";
  document.removeEventListener("keydown", onKey);
  unsubscribe?.();
  setDockHidden(false);
  if (job?.status === "running") toast("Still running in the background. It's in the dock, bottom right.");
}
const onKey = (e) => e.key === "Escape" && minimise();

function list() {
  return [...(drawer.getCurrent?.().list || [])].sort((a, b) => b.spend - a.spend);
}
function pickSet() {
  const all = list();
  if (drawer.mode === "checked") return all.filter((c) => drawer.selected.has(c.key));
  if (drawer.mode === "top15") return all.slice(0, 15);
  if (drawer.mode === "topbottom") {
    const top = all.slice(0, 15);
    const rest = all.slice(15);
    const ms = median(rest.map((c) => c.spend)) || 0;
    const meds = {};
    for (const c of rest) meds[c.goal] ??= median(rest.filter((x) => x.goal === c.goal).map((x) => x[c.goal]));
    const score = (c) => {
      const v = c[c.goal], m = meds[c.goal];
      if (v == null || !m) return Infinity;
      return lowerIsBetter(c.goal) ? m / v : v / m;
    };
    return [...top, ...rest.filter((c) => c.spend >= ms).sort((a, b) => score(a) - score(b)).slice(0, 10)];
  }
  return all.slice(0, 30);
}
const roastSet = () => list().filter((c) => drawer.selected.has(c.key)).slice(0, 5);

function marketBanner() {
  const cur = drawer.getCurrent?.();
  if (!cur) return "";
  const m = cur.market;
  const curs = (cur.currencies || []).join(", ");
  return `<div class="market-banner">${m ? `Market: <b>${esc(MARKET_NAMES[m] || m)}</b>` : "<b>All markets</b>"}${curs ? ` · money in ${esc(curs)}` : ""}${m ? "" : '<span class="note"> Pick a market in the header for a market-specific analysis.</span>'}</div>`;
}

function paint() {
  const aside = $("#drawer-root .drawer");
  if (!aside || !drawer) return;
  const { tab, client } = drawer;
  const enabled = state.config.claudeEnabled || !!client?.demo;
  aside.innerHTML = `
    <div class="dlg-head">
      <div><h2 id="drawer-title" style="font-size:18px">${tab === "test" ? "Read this test" : "Claude analysis"}</h2>
        <div class="note">${tab === "test" ? esc(drawer.testName) : esc(client?.name || "")}</div></div>
      <div class="controls">
        <button type="button" class="btn btn-close" data-minimise aria-label="Minimise" title="Minimise (keeps running)">–</button>
        <button type="button" class="btn btn-close" data-minimise aria-label="Close" title="Close">×</button>
      </div>
    </div>
    ${tab !== "test" && !drawer.viewOnly ? `<div class="drawer-tabs" role="tablist">
      <button type="button" role="tab" aria-selected="${tab === "strategy"}" data-tab="strategy">${icon.sparkle(15)} Strategy</button>
      <button type="button" role="tab" aria-selected="${tab === "roast"}" data-tab="roast">ROAST score</button>
    </div>` : ""}
    <div class="drawer-body">
      ${drawer.viewOnly ? `<div class="controls"><button type="button" class="btn" data-new>New analysis</button></div>` : tab === "roast" ? roastSetup() : tab === "test" ? testSetup() : strategySetup()}
      ${enabled ? "" : '<div class="error-panel">Claude analysis is off. Set ANTHROPIC_API_KEY on the server to turn it on.</div>'}
      <div id="job-output"></div>
    </div>`;
  paintOutput();
}

function strategySetup() {
  const set = pickSet();
  const spend = set.reduce((s, c) => s + c.spend, 0);
  const cur = [...new Set(set.map((c) => c.currency))];
  const notesKey = `notes.${drawer.client.id}.${drawer.getCurrent?.().market || "all"}`;
  return `
    ${marketBanner()}
    <div style="display:flex;flex-direction:column;gap:8px">
      <span class="label">Creatives to analyse</span>
      <div class="chips" role="group" aria-label="Creatives to analyse">
        ${MODES.map(([m, l]) => `<button type="button" class="chip" data-mode="${m}" aria-pressed="${drawer.mode === m}" ${m === "checked" && !drawer.selected.size ? "disabled" : ""}>${l(drawer.selected.size)}</button>`).join("")}
      </div>
      <span class="note">${set.length ? `${set.length} creatives · ${cur.length === 1 ? fmt.money(spend, cur[0]) : "mixed currencies"} of spend · up to 24 images, plus 3 frames each from the top 6 videos` : "No creatives selected. Tick creatives in the gallery or pick another option."}</span>
    </div>
    <label class="field"><span class="label">Context for Claude (optional)</span>
      <textarea class="textarea" id="analysis-notes" data-key="${esc(notesKey)}" rows="3" placeholder="Brand, product, objective, target CPA or ROAS, audience, what you want to learn…">${esc(load(notesKey, ""))}</textarea>
    </label>
    ${runRow(set.length > 0)}`;
}

function testSetup() {
  return `
    <label class="field"><span class="label">Context for Claude (optional)</span>
      <textarea class="textarea" id="analysis-notes" rows="3" placeholder="Anything Claude should know about this test…"></textarea>
    </label>
    ${runRow(true)}`;
}

function roastSetup() {
  const set = roastSet();
  const c = drawer.client;
  const market = drawer.getCurrent?.().market || "";
  const key = `roast.${c.id}.${market || "all"}`;
  const saved = load(key, {});
  const goals = set.map((x) => x.goal);
  const objective = saved.objective ?? OBJ_FOR_GOAL[goals.sort((a, b) => goals.filter((g) => g === b).length - goals.filter((g) => g === a).length)[0]] ?? "";
  const mode = set.length === 1 ? "A full ROAST of 1 creative." : set.length <= 3 ? `Comparison mode: ${set.length} creatives scored side by side.` : `Batch: each of the ${set.length} creatives gets its own ROAST.`;
  return `
    ${marketBanner()}
    <div style="display:flex;flex-direction:column;gap:8px">
      <span class="label">Creatives (1 to 5)</span>
      ${set.length
        ? set
            .map((x, i) => {
              const hasFile = x.format === "video" && x.playableVideoUrl;
              const up = drawer.uploads[x.key];
              const note = x.format !== "video" ? "Image" : hasFile ? (state.config.video ? "6 frames from the video" : "Cover image (video tools not installed)") : up ? `Uploaded video (${up.duration}s): 6 frames` : "No video file from the platform: cover image only";
              return `<div class="variant-pick">
                ${x.thumbnailUrl ? `<img src="${esc(x.thumbnailUrl)}" alt="" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}
                <span style="display:flex;flex-direction:column;min-width:0;flex:1">
                  <span class="n" title="${esc(x.adName)}">Creative ${i + 1}: ${esc(shortName(x.adName))}</span>
                  <span class="note">${platformBadge(x.platform, x.platformLabel)} ${esc(note)}</span>
                </span>
                ${x.format === "video" && !hasFile && state.config.video ? `<label class="btn btn-alt" style="cursor:pointer">Upload video<input type="file" accept="video/*" data-upload="${esc(x.key)}" class="sr-only"></label>` : ""}
              </div>`;
            })
            .join("")
        : `<div class="empty" style="padding:16px">Tick 1 to 5 creatives in the gallery, or open a creative and choose <b>ROAST</b>.</div>`}
      ${set.length ? `<span class="note">${mode}</span>` : ""}
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">
      <label class="field"><span>Objective</span>
        <select class="select" id="roast-objective" data-key="${esc(key)}">
          <option value="">Not set</option>
          ${state.config.roastObjectives.map((o) => `<option ${objective === o ? "selected" : ""}>${o}</option>`).join("")}
        </select></label>
      <label class="field"><span>Brand / product</span><input class="input" id="roast-brand" data-key="${esc(key)}" value="${esc(saved.brand ?? c.name)}"></label>
    </div>
    <label class="field"><span>Target audience</span><textarea class="textarea" id="roast-audience" data-key="${esc(key)}" rows="2" placeholder="Who it's for, in their words: e.g. working mums in KL who want a healthier coffee habit">${esc(saved.audience || "")}</textarea></label>
    <label class="field"><span>Focus question (optional)</span><input class="input" id="roast-focus" placeholder="e.g. Is the offer clear enough for a cold audience?"></label>
    <span class="note">The objective sets the weighting: Reach and Video Views favour Creative Power (65/35), Purchase, Leads and Installs favour Message Mechanics (40/60), Traffic is 50/50.</span>
    ${runRow(set.length > 0, "Run ROAST")}`;
}

function runRow(canRun, label = "Run analysis") {
  const job = drawer.jobId && getJob(drawer.jobId);
  const running = job?.status === "running";
  return `<div class="controls">
    ${running ? `<button type="button" class="btn" data-stop>Stop</button><button type="button" class="btn btn-alt" data-minimise>Minimise and keep running</button>` : `<button type="button" class="btn btn-primary" data-run ${state.config.claudeEnabled && canRun ? "" : "disabled"}>${label}</button>`}
  </div>`;
}

function paintOutput() {
  const out = $("#job-output");
  if (!out || !drawer) return;
  const job = drawer.jobId && getJob(drawer.jobId);
  if (!job) {
    out.innerHTML = "";
    return;
  }
  const running = job.status === "running";
  const head = `<div class="job-head"><span class="label">${esc(kindLabel(job))}${job.market ? ` · ${esc(job.market)}` : ""}</span>
    <span class="note">${running ? "Working. You can minimise this and keep using the dashboard." : job.status === "done" ? "Saved to Saved reports." : job.status === "cancelled" ? "Stopped." : ""}</span>
    ${job.status === "done" && job.kind !== "roast" ? '<button type="button" class="btn btn-sm" data-download>Download .md</button>' : ""}</div>`;
  let body;
  if (job.kind === "roast") {
    body = job.status === "done" && job.result
      ? renderRoast(job.result)
      : `<pre class="progress-log">${esc(job.text || "Starting…")}</pre>${running ? '<div class="skel" style="height:240px"></div>' : ""}`;
  } else {
    body = `<div class="report" aria-live="polite">${job.text ? renderMarkdown(job.text) : ""}${running && !job.text ? '<p class="working">Reading the creatives…</p>' : ""}</div>`;
  }
  out.innerHTML = head + body + (job.error ? `<div class="error-panel">${esc(job.error)}</div>` : "");
  // When a job starts or finishes, repaint so Run/Stop swap.
  if (drawer.lastRunning !== undefined && drawer.lastRunning !== running) {
    drawer.lastRunning = running;
    return paint();
  }
  drawer.lastRunning = running;
}

async function run() {
  const { client, tab } = drawer;
  const notes = $("#analysis-notes")?.value || "";
  const cur = drawer.getCurrent?.();
  try {
    let job;
    if (tab === "test") {
      ({ job } = await api(`/api/tests/${drawer.testId}/analyze`, { method: "POST", body: { notes } }));
    } else if (tab === "roast") {
      const set = roastSet();
      ({ job } = await api("/api/roast", {
        method: "POST",
        body: {
          clientId: client.id,
          market: cur?.market || null,
          creatives: set.map((c) => ({ adKeys: c.adKeys, uploadId: drawer.uploads[c.key]?.uploadId })),
          objective: $("#roast-objective").value,
          audience: $("#roast-audience").value,
          brand: $("#roast-brand").value,
          focus: $("#roast-focus").value,
        },
      }));
    } else {
      const set = pickSet();
      ({ job } = await api("/api/analyze", { method: "POST", body: { clientId: client.id, market: cur?.market || null, creatives: set.map((c) => c.adKeys), notes } }));
    }
    drawer.jobId = job.id;
    track(job);
    paint();
  } catch (err) {
    toast(err.message, true);
  }
}

function download(md, name) {
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(new Blob([md], { type: "text/markdown" })),
    download: `${name.replace(/[^\w-]+/g, "-").toLowerCase()}-${state.config.today}.md`,
  });
  a.click();
  URL.revokeObjectURL(a.href);
}

function onClick(e) {
  if (!drawer) return;
  const t = e.target;
  if (t.closest("[data-minimise]")) return minimise();
  const tab = t.closest("[data-tab]");
  if (tab) {
    drawer.tab = tab.dataset.tab;
    drawer.jobId = null;
    return paint();
  }
  const m = t.closest("[data-mode]");
  if (m && !m.disabled) {
    drawer.mode = m.dataset.mode;
    return paint();
  }
  if (t.closest("[data-run]")) return run();
  if (t.closest("[data-stop]")) return cancel(drawer.jobId);
  if (t.closest("[data-new]")) {
    drawer.viewOnly = false;
    drawer.jobId = null;
    return paint();
  }
  if (t.closest("[data-download]")) {
    const job = getJob(drawer.jobId);
    if (job) download(job.text, job.title);
  }
}

async function onChange(e) {
  const t = e.target;
  if (t.id === "analysis-notes" && t.dataset.key) save(t.dataset.key, t.value);
  if (["roast-objective", "roast-brand", "roast-audience"].includes(t.id)) {
    const key = t.dataset.key;
    save(key, { ...load(key, {}), [t.id.replace("roast-", "")]: t.value });
  }
  const up = t.closest("[data-upload]");
  if (up && up.files?.[0]) {
    const file = up.files[0];
    toast(`Uploading ${file.name}…`);
    try {
      const res = await fetch("/api/uploads", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || res.statusText);
      drawer.uploads[up.dataset.upload] = json;
      toast("Video uploaded. ROAST will use 6 frames from it.");
      paint();
    } catch (err) {
      toast(err.message, true);
    }
  }
}
document.addEventListener("input", (e) => {
  if (e.target.id === "analysis-notes" && e.target.dataset.key) save(e.target.dataset.key, e.target.value);
});

// ---------- saved reports view ----------
let rClient = null;
let rSelected = null;
let reports = null;

export function mountReports(root, signal, cl, itemId) {
  rClient = cl;
  rSelected = itemId;
  reports = null;
  topbar({ title: cl.name, sub: "Saved reports" });
  api(`/api/reports?client=${encodeURIComponent(cl.id)}`)
    .then((j) => {
      reports = j.reports;
      paintReports();
    })
    .catch((err) => (root.innerHTML = `<div class="error-panel">Couldn't load reports: ${esc(err.message)}</div>`));
  root.addEventListener("click", async (e) => {
    const r = reports?.find((x) => x.id === (rSelected || reports[0]?.id));
    if (!r) return;
    if (e.target.closest("[data-download]")) download(r.markdown, r.title);
    if (e.target.closest("[data-delete]")) {
      if (!confirm("Delete this report?")) return;
      await api(`/api/reports/${r.id}`, { method: "DELETE" });
      reports = reports.filter((x) => x.id !== r.id);
      rSelected = null;
      toast("Report deleted.");
      paintReports();
    }
  }, { signal });
  paintReports();
}

const KIND = { strategy: ["Strategy", "pill-accent"], test: ["Test read", "pill-test"], roast: ["ROAST", "pill-info"] };

export function paintReports() {
  const root = $("#content");
  topbar({ title: rClient.name, sub: "Saved reports", controls: `<a class="btn btn-primary" href="${href(rClient.id)}?analysis=1">New analysis</a>` });
  if (!reports) {
    root.innerHTML = `<div class="tests-layout"><div class="tests-list">${'<div class="skel" style="height:72px"></div>'.repeat(3)}</div><div class="test-detail skel" style="height:420px"></div></div>`;
    return;
  }
  if (!reports.length) {
    root.innerHTML = `<div class="empty">No saved reports yet. Every Claude analysis and ROAST is saved here automatically.</div>`;
    return;
  }
  const r = reports.find((x) => x.id === rSelected) || reports[0];
  const [kl, kc] = KIND[r.kind] || KIND.strategy;
  root.innerHTML = `
    <div class="tests-layout">
      <section class="tests-list" aria-label="Reports">
        ${reports
          .map((x) => {
            const [l, c] = KIND[x.kind] || KIND.strategy;
            return `<a class="test-row done" href="${href(rClient.id, "reports", x.id)}" ${x.id === r.id ? 'aria-current="page"' : ""}>
            <span class="meta"><span class="pill ${c}">${l}</span>${x.market ? `<span class="badge badge-soft">${esc(x.market)}</span>` : ""}${new Date(x.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
            <span class="name">${esc(x.title)}</span>
            ${x.creativeCount ? `<span class="foot">${x.creativeCount} creatives · ${x.currency ? fmt.money(x.spend, x.currency) : "mixed currencies"}</span>` : ""}
          </a>`;
          })
          .join("")}
      </section>
      <section class="card test-detail">
        <div class="card-head">
          <div><div class="chips"><span class="pill ${kc}">${kl}</span>${r.market ? `<span class="badge badge-soft">${esc(MARKET_NAMES[r.market] || r.market)}</span>` : ""}</div>
            <h2 style="margin-top:6px">${esc(r.title)}</h2><span class="note">${new Date(r.createdAt).toLocaleString("en-GB")}${r.notes ? ` · Context: ${esc(r.notes.slice(0, 140))}` : ""}</span></div>
          <div class="controls">${r.markdown ? '<button type="button" class="btn" data-download>Download .md</button>' : ""}<button type="button" class="btn" data-delete>Delete</button></div>
        </div>
        ${r.kind === "roast" ? renderRoast(r.roast) : `<div class="report">${renderMarkdown(r.markdown || "")}</div>`}
      </section>
    </div>`;
}
