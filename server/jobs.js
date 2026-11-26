// Background jobs for Claude work. A job keeps running on the server when
// the drawer is minimised or the tab is closed; the page polls for progress.
import crypto from "node:crypto";

const jobs = new Map();
const KEEP_MS = 6 * 3600 * 1000;

// run(job) streams text with job.append(), may set job.result, and returns
// when done. onDone(job) runs after success (e.g. to save the report).
export function startJob({ kind, clientId, market, title, run, onDone }) {
  const job = {
    id: crypto.randomUUID(),
    kind,
    clientId,
    market: market || null,
    title,
    status: "running",
    text: "",
    result: null,
    error: null,
    reportId: null,
    createdAt: Date.now(),
    finishedAt: null,
    controller: new AbortController(),
    append(t) {
      job.text += t;
    },
  };
  jobs.set(job.id, job);
  (async () => {
    try {
      await run(job);
      if (job.status === "running") {
        job.status = "done";
        if (onDone) await onDone(job);
      }
    } catch (err) {
      if (job.status === "running") {
        job.status = job.controller.signal.aborted ? "cancelled" : "error";
        job.error = job.controller.signal.aborted ? null : err.message;
        if (!job.controller.signal.aborted) console.error(`job ${kind}:`, err.message);
      }
    } finally {
      job.finishedAt = Date.now();
      setTimeout(() => jobs.delete(job.id), KEEP_MS).unref();
    }
  })();
  return job;
}

export const getJob = (id) => jobs.get(id) || null;

export function cancelJob(id) {
  const job = jobs.get(id);
  if (!job || job.status !== "running") return false;
  job.status = "cancelled";
  job.controller.abort();
  return true;
}

export function publicJob(job, offset = 0) {
  return {
    id: job.id,
    kind: job.kind,
    clientId: job.clientId,
    market: job.market,
    title: job.title,
    status: job.status,
    text: job.text.slice(offset),
    length: job.text.length,
    result: job.status === "done" ? job.result : null,
    error: job.error,
    reportId: job.reportId,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
  };
}

export function listJobs(clientId) {
  return [...jobs.values()].filter((j) => !clientId || j.clientId === clientId).sort((a, b) => b.createdAt - a.createdAt);
}
