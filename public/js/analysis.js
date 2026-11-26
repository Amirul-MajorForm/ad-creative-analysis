// Claude analysis drawer and the saved reports view.
import { $, esc, fmt, api, streamText, renderMarkdown, load, save, toast, lowerIsBetter, median } from "./util.js";
import { state, topbar, href } from "./core.js";

let drawer = null; // { client, getCurrent, opts, abort, markdown, mode }

const MODES = [
  ["checked", (n) => `Ticked (${n})`],
  ["top30", () => "Top 30 by spend"],
  ["top15", () => "Top 15"],
  ["topbottom", () => "Top 15 + bottom 10"],
];

// getCurrent() returns { list } of creatives under the current filters.
export function openAnalysis(client, getCurrent, opts = {}) {
  closeDrawer();
  const selected = opts.selected ? new Set(opts.selected) : new Set();
  drawer = {
    client,
    getCurrent,
    opts,
    selected,
    mode: opts.mode || (selected.size ? "checked" : "top30"),
    abort: null,
    markdown: "",
  };
  const root = $("#drawer-root");
  root.innerHTML = `<div class="drawer-scrim" data-close-drawer></div>
    <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title"></aside>`;
  root.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey);
  paintDrawer();
  root.querySelector("textarea, button")?.focus();
}

function closeDrawer() {
  if (!drawer) return;
  drawer.abort?.abort();
  const root = $("#drawer-root");
  root.removeEventListener("click", onClick);
  document.removeEventListener("keydown", onKey);
  root.innerHTML = "";
  drawer = null;
}
const onKey = (e) => e.key === "Escape" && closeDrawer();

function pickSet() {
  const list = [...(drawer.getCurrent?.().list || [])].sort((a, b) => b.spend - a.spend);
  if (drawer.mode === "checked") return list.filter((c) => drawer.selected.has(c.key));
  if (drawer.mode === "top15") return list.slice(0, 15);
  if (drawer.mode === "topbottom") {
    const top = list.slice(0, 15);
    const rest = list.slice(15);
    const ms = median(rest.map((c) => c.spend)) || 0;
    const meds = {};
    for (const c of rest) meds[c.goal] ??= median(rest.filter((x) => x.goal === c.goal).map((x) => x[c.goal]));
    const score = (c) => {
      const v = c[c.goal], m = meds[c.goal];
      if (v == null || !m) return Infinity;
      return lowerIsBetter(c.goal) ? m / v : v / m;
    };
    const bottom = rest.filter((c) => c.spend >= ms).sort((a, b) => score(a) - score(b)).slice(0, 10);
    return [...top, ...bottom];
  }
  return list.slice(0, 30);
}

function paintDrawer() {
  if (!drawer) return;
  const { client, opts } = drawer;
  const isTest = !!opts.testId;
  const set = isTest ? [] : pickSet();
  const spend = set.reduce((s, c) => s + c.spend, 0);
  const total = (drawer.getCurrent?.().list || []).reduce((s, c) => s + c.spend, 0);
  const notesKey = `notes.${client.id}`;
  const running = !!drawer.abort;
  const enabled = state.config.claudeEnabled;
  const aside = $("#drawer-root .drawer");
  aside.innerHTML = `
    <div class="dlg-head">
      <div><h2 id="drawer-title" style="font-size:18px">${isTest ? "Read this test" : "Claude analysis"}</h2>
      <div class="note">${isTest ? esc(opts.testName) : "Creative strategy from images, copy and results"}</div></div>
      <button type="button" class="btn btn-close" data-close-drawer aria-label="Close">×</button>
    </div>
    <div class="drawer-body">
      ${isTest ? "" : `
      <div style="display:flex;flex-direction:column;gap:8px">
        <span class="label">Creatives to analyse</span>
        <div class="chips" role="group" aria-label="Creatives to analyse">
          ${MODES.map(([m, l]) => `<button type="button" class="chip" data-mode="${m}" aria-pressed="${drawer.mode === m}" ${m === "checked" && !drawer.selected.size ? "disabled" : ""}>${l(drawer.selected.size)}</button>`).join("")}
        </div>
        <span class="note">${set.length ? `${set.length} creatives · ${fmt.money(spend)} of spend${total ? ` (${fmt.share(spend / total)})` : ""} · images sent for up to 24` : "No creatives selected. Tick creatives in the gallery or pick another option."}</span>
      </div>`}
      <label class="field"><span class="label">Context for Claude (optional)</span>
        <textarea class="textarea" id="analysis-notes" rows="3" placeholder="Brand, product, objective, target CPA or ROAS, audience, what you want to learn…">${esc(load(notesKey, ""))}</textarea>
      </label>
      <div class="controls">
        ${running
          ? '<button type="button" class="btn" data-stop>Stop</button><span class="note">Claude is working. This can take a minute or two.</span>'
          : `<button type="button" class="btn btn-primary" data-run ${enabled && (isTest || set.length) ? "" : "disabled"}>Run analysis</button>`}
        ${drawer.markdown && !running ? '<button type="button" class="btn" data-download>Download .md</button>' : ""}
        ${!running && drawer.markdown ? '<span class="note">Saved to Saved reports.</span>' : ""}
      </div>
      ${enabled ? "" : '<div class="error-panel">Claude analysis is off. Set ANTHROPIC_API_KEY on the server to turn it on.</div>'}
      <div class="report" id="report" aria-live="polite">${drawer.markdown ? renderMarkdown(drawer.markdown) : ""}${running && !drawer.markdown ? '<p class="working">Reading the creatives…</p>' : ""}</div>
      <p class="note">Video ads are judged from the cover frame, copy and retention metrics, not the full video.</p>
    </div>`;
  aside.querySelector("#analysis-notes").addEventListener("input", (e) => save(notesKey, e.target.value));
}

async function run() {
  const { client, opts } = drawer;
  const set = opts.testId ? [] : pickSet();
  const notes = $("#analysis-notes")?.value || "";
  drawer.abort = new AbortController();
  drawer.markdown = "";
  paintDrawer();
  const d = drawer;
  try {
    const path = opts.testId ? `/api/tests/${opts.testId}/analyze` : "/api/analyze";
    const body = opts.testId ? { notes } : { clientId: client.id, creatives: set.map((c) => c.adKeys), notes, title: `${client.name}: ${set.length} creatives` };
    await streamText(path, body, {
      signal: d.abort.signal,
      onChunk: (text) => {
        d.markdown = text;
        const el = $("#report");
        if (el && drawer === d) el.innerHTML = renderMarkdown(text);
      },
    });
  } catch (err) {
    if (err.name !== "AbortError") d.markdown += `\n\n> ${err.message}`;
  } finally {
    d.abort = null;
    if (drawer === d) paintDrawer();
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
  if (e.target.closest("[data-close-drawer]")) return closeDrawer();
  const m = e.target.closest("[data-mode]");
  if (m && !m.disabled) {
    drawer.mode = m.dataset.mode;
    return paintDrawer();
  }
  if (e.target.closest("[data-run]")) return run();
  if (e.target.closest("[data-stop]")) return drawer.abort?.abort();
  if (e.target.closest("[data-download]")) return download(drawer.markdown, `majorcanvas-${drawer.client.id}`);
}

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

export function paintReports() {
  const root = $("#content");
  topbar({ title: rClient.name, sub: "Saved reports", controls: `<a class="btn btn-primary" href="${href(rClient.id)}?analysis=1">New analysis</a>` });
  if (!reports) {
    root.innerHTML = `<div class="tests-layout"><div class="tests-list">${'<div class="skel" style="height:72px"></div>'.repeat(3)}</div><div class="test-detail skel" style="height:420px"></div></div>`;
    return;
  }
  if (!reports.length) {
    root.innerHTML = `<div class="empty">No saved reports yet. Every Claude analysis is saved here automatically.</div>`;
    return;
  }
  const r = reports.find((x) => x.id === rSelected) || reports[0];
  root.innerHTML = `
    <div class="tests-layout">
      <section class="tests-list" aria-label="Reports">
        ${reports
          .map((x) => `<a class="test-row ${x.kind === "test" ? "" : "done"}" href="${href(rClient.id, "reports", x.id)}" ${x.id === r.id ? 'aria-current="page"' : ""}>
            <span class="meta"><span class="pill ${x.kind === "test" ? "pill-test" : "pill-accent"}">${x.kind === "test" ? "Test read" : "Strategy"}</span>${new Date(x.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
            <span class="name">${esc(x.title)}</span>
            ${x.creativeCount ? `<span class="foot">${x.creativeCount} creatives · ${fmt.money(x.spend)}</span>` : ""}
          </a>`)
          .join("")}
      </section>
      <section class="card test-detail">
        <div class="card-head">
          <div><h2>${esc(r.title)}</h2><span class="note">${new Date(r.createdAt).toLocaleString("en-GB")}${r.notes ? ` · Context: ${esc(r.notes.slice(0, 140))}` : ""}</span></div>
          <div class="controls"><button type="button" class="btn" data-download>Download .md</button><button type="button" class="btn" data-delete>Delete</button></div>
        </div>
        <div class="report">${renderMarkdown(r.markdown || "")}</div>
      </section>
    </div>`;
}
