// Creative tests: list, detail with results, and the add-to-test dialog.
import { $, esc, fmt, mval, api, shortName, tipAttr, METRICS, GOAL_LABEL, lowerIsBetter, platformBadge, icon, toast } from "./util.js";
import { state, loadTests, topbar, href, go, renderSidebar } from "./core.js";
import { adMock, wireAdMocks } from "./admock.js";
import { openAnalysis } from "./analysis.js";

const VARIABLES = ["Hook", "Format", "Offer", "Copy", "Visual", "CTA", "Length", "Audience", "Other"];
let client = null;
let selectedId = null;
const results = new Map(); // testId -> { at, data, error, loading }

export function mount(root, signal, cl, itemId) {
  client = cl;
  selectedId = itemId;
  loadTests(client.id, { force: true }).then(() => paint()).catch((err) => {
    root.innerHTML = `<div class="error-panel">Couldn't load tests: ${esc(err.message)}</div>`;
  });

  root.addEventListener("click", async (e) => {
    const t = e.target;
    const test = currentTest();
    if (t.closest("[data-new-test]")) {
      toast("Tick two or more creatives, then choose Add to creative test.");
      return go(href(client.id));
    }
    if (!test) return;
    if (t.closest("[data-ask-claude]")) return openAnalysis(client, null, { testId: test.id, testName: test.name });
    if (t.closest("[data-refresh-test]")) return fetchResults(test, true);
    if (t.closest("[data-end-test]")) {
      const r = results.get(test.id)?.data;
      await save(test, { status: "ended", winner: r?.conclusive ? r.leader : null });
      return toast(r?.conclusive ? `Test ended. Variant ${r.leader} is marked as the winner.` : "Test ended with no clear winner.");
    }
    if (t.closest("[data-reopen-test]")) return save(test, { status: "live", winner: null });
    if (t.closest("[data-delete-test]")) {
      if (!confirm(`Delete "${test.name}"? This only removes it from MajorCanvas; your ads are not changed.`)) return;
      await api(`/api/tests/${test.id}`, { method: "DELETE" });
      await loadTests(client.id, { force: true });
      selectedId = null;
      renderSidebar();
      return go(href(client.id, "tests"));
    }
  }, { signal });
  wireAdMocks(root, null);
  topbar({ title: client.name, sub: "Creative tests" });
}

async function save(test, patch) {
  try {
    await api(`/api/tests/${test.id}`, { method: "PATCH", body: patch });
    await loadTests(client.id, { force: true });
    renderSidebar();
    paint();
  } catch (err) {
    toast(err.message, true);
  }
}

function currentTest() {
  const tests = state.tests.get(client.id) || [];
  return tests.find((t) => t.id === selectedId) || tests.find((t) => t.status !== "ended") || tests[0] || null;
}

async function fetchResults(test, refresh = false) {
  const prev = results.get(test.id);
  results.set(test.id, { ...prev, loading: true, error: null });
  paint();
  try {
    const { results: data } = await api(`/api/tests/${test.id}/results${refresh ? "?refresh=1" : ""}`);
    results.set(test.id, { at: Date.now(), data, loading: false });
  } catch (err) {
    results.set(test.id, { ...prev, loading: false, error: err.message });
  }
  paint();
}

export function paint() {
  if (!client) return;
  const tests = state.tests.get(client.id);
  const root = $("#content");
  const live = (tests || []).filter((t) => t.status !== "ended");
  const done = (tests || []).filter((t) => t.status === "ended");
  topbar({
    title: client.name,
    sub: "Creative tests",
    controls: `<span class="muted" style="font-size:12.5px">${live.length} live · ${done.length} completed</span>
      <button type="button" class="btn btn-primary" data-new-test>+ New test</button>`,
  });
  $("#topbar [data-new-test]").addEventListener("click", () => {
    toast("Tick two or more creatives, then choose Add to creative test.");
    go(href(client.id));
  });
  if (!tests) {
    root.innerHTML = `<div class="tests-layout"><div class="tests-list">${'<div class="skel" style="height:84px"></div>'.repeat(3)}</div><div class="test-detail skel" style="height:520px"></div></div>`;
    return;
  }
  if (!tests.length) {
    root.innerHTML = `<div class="empty">No creative tests yet. In <a href="${href(client.id)}">Creatives</a>, tick two or more creatives and choose <b>Add to creative test</b>.</div>`;
    return;
  }
  const test = currentTest();
  const r = results.get(test.id);
  if (!r) fetchResults(test);

  root.innerHTML = `
    <div class="tests-layout">
      <section class="tests-list" aria-label="Tests">
        ${live.length ? `<span class="label" style="padding:0 2px">Live</span>${live.map((t) => row(t, t.id === test.id)).join("")}` : ""}
        ${done.length ? `<span class="label" style="padding:10px 2px 0">Completed</span>${done.map((t) => row(t, t.id === test.id)).join("")}` : ""}
      </section>
      <section class="card test-detail" aria-label="${esc(test.name)}">${detail(test, r)}</section>
    </div>`;
}

function verdict(t, data) {
  if (t.status === "ended") return t.winner ? { cls: "pill-good", text: `Winner: ${t.winner}` } : { cls: "pill-neutral", text: "No clear winner" };
  if (!data) return { cls: "pill-neutral", text: "Loading" };
  if (!data.leader) return { cls: "pill-neutral", text: "Too early" };
  if (data.conclusive) return { cls: "pill-good", text: `${data.leader} wins` };
  return { cls: "pill-warn", text: data.confidence != null ? `${data.leader} ahead, ${Math.round(data.confidence * 100)}%` : `${data.leader} ahead` };
}

function row(t, active) {
  const v = verdict(t, results.get(t.id)?.data);
  const day = Math.max(0, Math.min(daysBetween(t.startDate, t.endDate), daysBetween(t.startDate, state.config.today)));
  return `<a class="test-row ${t.status === "ended" ? "done" : ""}" href="${href(client.id, "tests", t.id)}" ${active ? 'aria-current="page"' : ""}>
    <span class="meta"><span class="pill ${t.status === "ended" ? "pill-neutral" : "pill-test"}">${esc(t.variable || "Test")}</span>${t.variants.length} variants · ${GOAL_LABEL[t.goal] || "CPA"}</span>
    <span class="name">${esc(t.name)}</span>
    <span class="foot"><span>${t.status === "ended" ? `${fmt.date(t.startDate)} – ${fmt.date(t.endDate)}` : `Day ${day} of ${daysBetween(t.startDate, t.endDate)}`}</span><span class="pill ${v.cls}">${esc(v.text)}</span></span>
  </a>`;
}

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;

function detail(t, r) {
  const data = r?.data;
  const goal = data?.goal || t.goal;
  const head = `
    <div class="card-head" style="align-items:flex-start">
      <div style="display:flex;flex-direction:column;gap:6px;min-width:0">
        <div class="chips">
          ${[...new Set(t.variants.map((v) => v.platform).filter(Boolean))].map((p) => platformBadge(p)).join("")}
          <span class="pill pill-test">Variable: ${esc((t.variable || "other").toLowerCase())}</span>
          <span class="pill ${t.status === "ended" ? "pill-neutral" : "pill-good"}">${t.status === "ended" ? "Ended" : "Live"}</span>
        </div>
        <h2>${esc(t.name)}</h2>
        <span class="note">${fmt.date(t.startDate)} – ${fmt.date(t.endDate)} · goal metric ${GOAL_LABEL[goal]}</span>
      </div>
      <div class="controls">
        <button type="button" class="btn" data-ask-claude ${state.config.claudeEnabled || client.demo ? "" : "disabled title=\"Set ANTHROPIC_API_KEY to turn this on\""}>${icon.sparkle(15)} Ask Claude to read this test</button>
        ${t.status === "ended" ? '<button type="button" class="btn" data-reopen-test>Reopen</button>' : '<button type="button" class="btn" data-end-test>End test</button>'}
        <button type="button" class="btn btn-icon" data-refresh-test aria-label="Refresh results" title="Refresh results">${icon.refresh()}</button>
        <button type="button" class="btn" data-delete-test>Delete</button>
      </div>
    </div>
    ${t.hypothesis ? `<div class="hypo"><span class="label">Hypothesis</span><span>${esc(t.hypothesis)}</span></div>` : ""}`;

  if (r?.error) return `${head}<div class="error-panel">Couldn't load results: ${esc(r.error)}. Try Refresh.</div>`;
  if (!data) return `${head}<p class="progress-line">Loading results for the test dates…</p><div class="variants">${'<div class="skel" style="height:520px"></div>'.repeat(Math.min(3, t.variants.length))}</div>`;

  const label = GOAL_LABEL[goal];
  const curs = [...new Set(data.variants.filter((v) => v.total).map((v) => v.total.currency))];
  const cur = curs.length === 1 ? curs[0] : null;
  const leader = data.variants.find((v) => v.label === data.leader);
  const runner = data.variants.filter((v) => v.value != null && v.label !== data.leader)[0];
  let box;
  if (!data.leader) {
    box = `<div class="callout edge-warn"><span class="label">Too early</span><span class="big">Not enough data yet</span><p>At least two variants need spend and a ${esc(label)} inside the test dates.</p></div>`;
  } else {
    const fmtGoal = (v) => mval(goal, v, cur);
    const conf = data.confidence != null ? `Confidence ${Math.round(data.confidence * 100)}% (aim for 95%).` : `No significance test for ${esc(label)}; compare with care.`;
    const more = !data.conclusive && data.daysMore ? ` About ${data.daysMore} more day${data.daysMore > 1 ? "s" : ""} at the current spend.` : "";
    box = `<div class="callout ${data.conclusive ? "edge-good" : "edge-warn"}">
      <span class="label">${data.conclusive ? "Conclusive" : "Not conclusive yet"}</span>
      <span class="big">${esc(data.leader)} is ahead by ${fmt.share(data.gap)}</span>
      <p>${esc(label)} ${fmtGoal(leader.value)} vs ${fmtGoal(runner?.value)}. ${conf}${more}</p>
    </div>`;
  }
  const pct = data.totalDays ? Math.min(1, data.elapsedDays / data.totalDays) : 0;
  const budget = t.budget ? Math.min(1, data.spent / t.budget) : null;
  const paceState = budget == null ? "" : budget > pct + 0.15 ? "bad" : budget < pct - 0.15 ? "warn" : "good";
  const progress = `<div class="callout">
      <span class="label">Progress</span>
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-2);gap:8px;flex-wrap:wrap"><span>Day ${data.elapsedDays} of ${data.totalDays}</span><span>${cur ? fmt.money(data.spent, cur) : "Mixed currencies"} spent${t.budget ? ` of ${fmt.money(t.budget, cur)} budget` : ""}</span></div>
      <div class="pace" role="img" aria-label="${Math.round((budget ?? pct) * 100)}% ${budget != null ? "of budget spent" : "of the test time elapsed"}, ${Math.round(pct * 100)}% of time elapsed">
        <div class="fill" style="width:${Math.round((budget ?? pct) * 100)}%;${paceState === "bad" ? "background:var(--bad)" : paceState === "warn" ? "background:var(--warn)" : budget == null ? "background:var(--accent)" : ""}"></div>
        <div class="tick" style="left:${Math.round(pct * 100)}%"></div>
      </div>
      <span class="note">${budget == null ? "No budget set. The bar shows time elapsed." : paceState === "good" ? "On pace. The tick marks time elapsed." : paceState === "bad" ? "Spending ahead of time. The tick marks time elapsed." : "Spending behind time. The tick marks time elapsed."}</span>
    </div>`;

  const variants = data.variants
    .map((v) => {
      const snap = t.variants.find((x) => x.label === v.label) || {};
      const ad = v.total ? { ...v.total, _key: `${v.total.platform}:${v.total.accountId}:${v.total.adId}` } : { platform: snap.platform, platformLabel: snap.platform === "ttads" ? "TikTok" : "Meta", format: snap.format, thumbnailUrl: snap.thumbnailUrl, adName: snap.name, body: "" };
      const keys = ["spend", "ctr", goal, ...(ad.format === "video" ? ["hookRate", "holdRate"] : ["cpm", "cpc"]), "conversions"].filter((k, i, a) => a.indexOf(k) === i).slice(0, 6);
      const lead = v.label === data.leader;
      return `<div class="variant ${lead ? "leading" : ""}">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
          <b style="font-size:13px">${esc(v.label)}</b>
          ${lead ? `<span class="pill ${data.conclusive ? "pill-good" : "pill-warn"}">${data.conclusive ? "winner" : "leading"}</span>` : ""}
          ${t.winner === v.label ? '<span class="pill pill-good">marked winner</span>' : ""}
        </div>
        ${adMock(ad, ad.brandName || client.name)}
        <span class="note" title="${esc(snap.name || ad.adName || "")}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(shortName(snap.name || ad.adName || ""))}${v.adKeys.length > 1 ? ` · ${v.adKeys.length} ads` : ""}</span>
        ${v.total ? `<div class="metrics">${keys
          .map((k) => {
            const other = data.variants.filter((x) => x !== v && x.total?.[k] != null).map((x) => x.total[k]);
            const best = other.length && v.total[k] != null && (lowerIsBetter(k) ? v.total[k] < Math.min(...other) : METRICS[k].up ? v.total[k] > Math.max(...other) : false);
            return `<div class="metric ${k === goal ? "goal" : ""}" ${tipAttr(METRICS[k].tip)}><span class="l">${METRICS[k].label}</span><span class="v ${best ? "good" : ""}">${mval(k, v.total[k], v.total.currency, { compact: true })}</span></div>`;
          })
          .join("")}</div>` : `<p class="note">No delivery in the test dates yet.</p>`}
      </div>`;
    })
    .join("");

  return `${head}
    <div class="two-col">${box}${progress}</div>
    <div class="variants">${variants}</div>
    <p class="note">${data.rateLabel ? `Confidence compares the variants' ${esc(data.rateLabel)} (two-proportion test), a close stand-in for ${esc(label)}. ` : ""}Only delivery inside the test dates counts. Tests are saved in MajorCanvas; your ads in Meta and TikTok are not changed.${r.at ? ` Results ${fmt.ago(r.at)}.` : ""}</p>`;
}

// ---------- add to creative test ----------
export async function openAddToTest(cl, creatives, onDone) {
  if (!creatives.length) return;
  const tests = await loadTests(cl.id).catch(() => []);
  const live = tests.filter((t) => t.status !== "ended");
  const goals = creatives.map((c) => c.goal);
  const goal = goals.sort((a, b) => goals.filter((g) => g === b).length - goals.filter((g) => g === a).length)[0] || "cpa";
  const today = state.config.today;
  const in14 = new Date(Date.parse(today) + 13 * 86400000).toISOString().slice(0, 10);
  let mode = "new";
  let variable = "Hook";

  const dlg = $("#dialog");
  const render = () => {
    dlg.innerHTML = `
      <form method="dialog" style="width:560px;max-width:100%" id="test-form">
        <div class="dlg-head"><h2>Add to creative test</h2><button type="button" class="btn btn-close" data-close aria-label="Close">×</button></div>
        <div class="dlg-body">
          <div style="display:flex;flex-direction:column;gap:8px">
            <span class="label">${creatives.length} creative${creatives.length > 1 ? "s" : ""} selected</span>
            ${creatives
              .map((c, i) => `<div class="variant-pick">
                ${c.thumbnailUrl ? `<img src="${esc(c.thumbnailUrl)}" alt="" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}
                <span class="n" title="${esc(c.adName)}">${esc(shortName(c.adName))}</span>
                <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted)">Variant <input class="input" name="label-${i}" value="${esc(String.fromCharCode(65 + i))}" style="width:110px;padding:4px 8px" aria-label="Variant name for ${esc(c.adName)}" required></label>
              </div>`)
              .join("")}
          </div>
          <div class="seg" role="radiogroup" aria-label="Test" style="align-self:flex-start">
            <button type="button" role="radio" aria-checked="${mode === "new"}" data-mode="new">New test</button>
            <button type="button" role="radio" aria-checked="${mode === "existing"}" data-mode="existing" ${live.length ? "" : "disabled"}>Existing test (${live.length} live)</button>
          </div>
          ${mode === "existing" ? `
            <label class="field"><span>Test</span>
              <select class="select" name="testId">${live.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select>
            </label>
            <p class="note">The selected creatives are added as new variants.</p>` : `
            <label class="field"><span>Test name</span><input class="input" name="name" required placeholder="e.g. Hook test: face first vs product first"></label>
            <div class="field"><span id="var-label">What's being tested</span>
              <div class="chips" role="group" aria-labelledby="var-label">${VARIABLES.map((v) => `<button type="button" class="chip" data-variable="${v}" aria-pressed="${variable === v}">${v}</button>`).join("")}</div>
            </div>
            <label class="field"><span>Hypothesis</span><textarea class="textarea" name="hypothesis" rows="2" placeholder="A will beat B on ${GOAL_LABEL[goal]} because…"></textarea></label>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px">
              <label class="field"><span>Goal metric</span><select class="select" name="goal">${Object.entries(GOAL_LABEL).map(([k, l]) => `<option value="${k}" ${k === goal ? "selected" : ""}>${l}</option>`).join("")}</select></label>
              <label class="field"><span>Start</span><input class="input" type="date" name="startDate" value="${today}" required></label>
              <label class="field"><span>End</span><input class="input" type="date" name="endDate" value="${in14}" required></label>
              <label class="field"><span>Budget (optional)</span><input class="input" type="number" min="0" step="1" name="budget" placeholder="${esc(creatives[0]?.currency || "")}"></label>
            </div>
            <p class="note">Set the start to when the variants began running if they're already live. Only delivery between these dates counts. Saved in MajorCanvas for the whole team; your ads in Meta and TikTok are not changed.</p>`}
          <div class="error-panel" id="test-error" hidden></div>
        </div>
        <div class="dlg-foot">
          <button type="button" class="btn" data-close>Cancel</button>
          <button type="submit" class="btn btn-primary">${mode === "new" ? "Create test" : "Add to test"}</button>
        </div>
      </form>`;
  };
  render();
  dlg.showModal();

  const onClick = (e) => {
    const m = e.target.closest("[data-mode]");
    if (m && !m.disabled) {
      mode = m.dataset.mode;
      render();
    }
    const v = e.target.closest("[data-variable]");
    if (v) {
      variable = v.dataset.variable;
      dlg.querySelectorAll("[data-variable]").forEach((b) => b.setAttribute("aria-pressed", b === v));
    }
  };
  const onSubmit = async (e) => {
    if (e.target.id !== "test-form") return;
    e.preventDefault();
    const fd = new FormData(e.target);
    const variants = creatives.map((c, i) => ({
      label: String(fd.get(`label-${i}`) || "").trim(),
      adKeys: c.adKeys,
      name: c.adName,
      thumbnailUrl: c.thumbnailUrl && !c.thumbnailUrl.startsWith("data:") ? c.thumbnailUrl : null,
      platform: c.platform,
      format: c.format,
    }));
    try {
      let saved;
      if (mode === "existing") {
        const t = live.find((x) => x.id === fd.get("testId"));
        const taken = new Set(t.variants.map((v) => v.label));
        for (const v of variants) while (taken.has(v.label)) v.label += "'";
        ({ test: saved } = await api(`/api/tests/${t.id}`, { method: "PATCH", body: { variants: [...t.variants, ...variants] } }));
      } else {
        if (variants.length < 2) throw new Error("A new test needs at least 2 creatives. Tick another one, or add this one to an existing test.");
        ({ test: saved } = await api("/api/tests", {
          method: "POST",
          body: {
            clientId: cl.id,
            name: fd.get("name"),
            variable,
            hypothesis: fd.get("hypothesis"),
            goal: fd.get("goal"),
            startDate: fd.get("startDate"),
            endDate: fd.get("endDate"),
            budget: fd.get("budget"),
            variants,
          },
        }));
      }
      dlg.close();
      await loadTests(cl.id, { force: true });
      renderSidebar();
      toast(`Saved to "${saved.name}".`);
      onDone?.(saved);
    } catch (err) {
      const box = $("#test-error");
      box.textContent = err.message;
      box.hidden = false;
    }
  };
  dlg.addEventListener("click", onClick);
  dlg.addEventListener("submit", onSubmit);
  dlg.addEventListener("close", () => {
    dlg.removeEventListener("click", onClick);
    dlg.removeEventListener("submit", onSubmit);
  }, { once: true });
}
