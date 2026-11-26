// Tracks Claude jobs running on the server, so analyses keep going while the
// drawer is minimised, across pages, and after a reload. Shows them in a dock.
import { $, esc, api, load, save, toast, icon } from "./util.js";

const jobs = new Map(); // id -> job (text accumulates)
const listeners = new Set();
let timer = null;
let openHandler = () => {};
let dockHidden = false;

export const onJobsChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const getJob = (id) => jobs.get(id) || null;
export const jobsList = () => [...jobs.values()];
export const setOpenHandler = (fn) => (openHandler = fn);
const notify = () => {
  listeners.forEach((fn) => fn());
  renderDock();
};

function persist() {
  save("jobs", [...jobs.values()].filter((j) => !j.dismissed).map((j) => j.id).slice(0, 12));
}

export function track(job) {
  jobs.set(job.id, { ...job, text: job.text || "", dismissed: false });
  persist();
  notify();
  schedule();
}

export async function resumeJobs() {
  for (const id of load("jobs", [])) {
    try {
      const { job } = await api(`/api/jobs/${id}`);
      jobs.set(id, { ...job, dismissed: false });
    } catch {
      /* finished long ago or server restarted */
    }
  }
  persist();
  notify();
  schedule();
}

function schedule() {
  clearTimeout(timer);
  if ([...jobs.values()].some((j) => j.status === "running")) timer = setTimeout(poll, 1200);
}

async function poll() {
  for (const j of jobs.values()) {
    if (j.status !== "running") continue;
    try {
      const { job } = await api(`/api/jobs/${j.id}?offset=${j.text.length}`);
      j.text += job.text;
      const finished = job.status !== "running";
      Object.assign(j, { status: job.status, result: job.result, error: job.error, reportId: job.reportId, finishedAt: job.finishedAt });
      if (finished && job.status === "done") toast(`${kindLabel(j)} ready: ${j.title}`);
      if (finished && job.status === "error") toast(`${kindLabel(j)} failed: ${job.error}`, true);
    } catch (err) {
      j.status = "error";
      j.error = err.message;
    }
  }
  notify();
  schedule();
}

export async function cancel(id) {
  await api(`/api/jobs/${id}/cancel`, { method: "POST" }).catch(() => {});
  const j = jobs.get(id);
  if (j) j.status = "cancelled";
  notify();
}

export function dismiss(id) {
  const j = jobs.get(id);
  if (j) j.dismissed = true;
  persist();
  notify();
}

export const kindLabel = (j) => (j.kind === "roast" ? "ROAST" : j.kind === "test" ? "Test read" : "Claude analysis");

// The dock is hidden while the drawer is open (it shows the same jobs).
export function setDockHidden(hidden) {
  dockHidden = hidden;
  renderDock();
}

function elapsed(j) {
  const s = Math.round(((j.finishedAt || Date.now()) - j.createdAt) / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function renderDock() {
  const root = $("#dock-root");
  if (!root) return;
  const list = [...jobs.values()].filter((j) => !j.dismissed);
  if (dockHidden || !list.length) {
    root.innerHTML = "";
    return;
  }
  root.innerHTML = `<div class="dock" role="region" aria-label="Background analyses">${list
    .map((j) => {
      const st = j.status === "running" ? `<span class="spin" aria-hidden="true"></span>Running ${elapsed(j)}` : j.status === "done" ? "Ready" : j.status === "cancelled" ? "Stopped" : "Failed";
      return `<div class="dock-item ${j.status}">
        <button type="button" class="dock-open" data-dock-open="${esc(j.id)}">
          <span class="dock-kind">${icon.sparkle(14)} ${esc(kindLabel(j))}${j.market ? ` · ${esc(j.market)}` : ""}</span>
          <span class="dock-title">${esc(j.title)}</span>
          <span class="dock-status">${st}</span>
        </button>
        <button type="button" class="btn-close dock-x" data-dock-dismiss="${esc(j.id)}" aria-label="${j.status === "running" ? "Hide (keeps running)" : "Dismiss"}" title="${j.status === "running" ? "Hide (keeps running)" : "Dismiss"}">×</button>
      </div>`;
    })
    .join("")}</div>`;
}

document.addEventListener("click", (e) => {
  const open = e.target.closest("[data-dock-open]");
  if (open) return openHandler(open.dataset.dockOpen);
  const x = e.target.closest("[data-dock-dismiss]");
  if (x) dismiss(x.dataset.dockDismiss);
});
// Keep the running timer ticking.
setInterval(() => {
  if ([...jobs.values()].some((j) => j.status === "running" && !j.dismissed)) renderDock();
}, 1000);
