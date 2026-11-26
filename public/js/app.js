// MajorCanvas entry: loads config and clients, routes between views.
import { $, api, esc, icon, installTooltips } from "./util.js";
import { resumeJobs } from "./jobs.js";
import { state, parseRoute, clientById, applyAccent, setTheme, renderSidebar, href, go, loadTests, topbar } from "./core.js";
import * as home from "./home.js";
import * as creatives from "./creatives.js";
import * as tests from "./tests.js";
import { mountReports } from "./analysis.js";

let viewCtl = null;

function route() {
  const r = parseRoute();
  state.route = r;
  const client = r.clientId ? clientById(r.clientId) : null;
  if (r.clientId && !client) {
    go("#/");
    return;
  }
  state.client = client;
  applyAccent(client);
  document.title = client ? `${client.name} · MajorCanvas` : "MajorCanvas";
  $("#app").classList.remove("nav-open");
  if (client) loadTests(client.id).then(renderSidebar).catch(() => {});
  renderSidebar();

  viewCtl?.abort();
  viewCtl = new AbortController();
  const root = $("#content");
  root.innerHTML = "";
  $("#dialog").open && $("#dialog").close();

  if (!client) {
    state.rerender = () => {};
    home.mount(root, viewCtl.signal);
  } else if (r.view === "tests") {
    state.rerender = () => {};
    tests.mount(root, viewCtl.signal, client, r.itemId);
    tests.paint();
  } else if (r.view === "reports") {
    state.rerender = () => {};
    mountReports(root, viewCtl.signal, client, r.itemId);
  } else {
    let queued = false;
    // Batch repaints while ads stream in.
    state.rerender = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (state.route.view === "creatives" && state.client === client) creatives.paint();
      });
    };
    creatives.mount(root, viewCtl.signal, client, r.params);
  }
  window.scrollTo(0, 0);
}

async function init() {
  try {
    state.config = await api("/api/config");
    const { clients, markets } = await api("/api/clients");
    state.clients = clients;
    state.markets = markets;
  } catch (err) {
    renderSidebar();
    topbar({ title: "MajorCanvas" });
    $("#content").innerHTML = `<div class="error-panel">Couldn't reach Two Minute Reports: ${esc(err.message)}. Check TMR_API_KEY and TMR_TEAM_ID on the server, then reload.</div>`;
    return;
  }

  // Sidebar: client picker, theme, mobile menu.
  $("#sidebar").addEventListener("change", (e) => {
    if (e.target.id === "client-select") go(e.target.value ? href(e.target.value) : "#/");
  });
  $("#sidebar").addEventListener("click", (e) => {
    if (e.target.closest("#theme-toggle")) {
      setTheme(document.documentElement.dataset.theme !== "dark");
      renderSidebar();
    }
  });
  $("#topbar").addEventListener("click", (e) => {
    if (e.target.closest("#menu-btn")) $("#app").classList.add("nav-open");
  });
  $("#scrim").addEventListener("click", () => $("#app").classList.remove("nav-open"));

  // Dialogs close on their × / Cancel, or a click on the backdrop.
  const dlg = $("#dialog");
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-close]")) dlg.close();
  });
  dlg.addEventListener("close", () => {
    dlg.querySelectorAll("video").forEach((v) => v.pause());
  });

  // A video the platform still refuses: say so, with a link to view it there.
  document.addEventListener("error", (e) => {
    const v = e.target;
    if (v.tagName !== "VIDEO" || !v.matches("[data-mc-video]")) return;
    const box = document.createElement("div");
    box.className = "video-error";
    const link = v.dataset.fallbackUrl;
    box.innerHTML = `<span>This video couldn't be loaded from the platform. Press refresh at the top of the page, then try again.</span>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">Watch it on the platform</a>` : ""}`;
    v.replaceWith(box);
  }, true);

  // Expired CDN thumbnails: swap in a plain placeholder.
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (img.tagName !== "IMG" || !img.matches("[data-thumb]")) return;
    const ph = document.createElement("span");
    ph.className = "noimg";
    ph.innerHTML = `${icon.image()}Preview link expired. Refresh to load it again.`;
    img.replaceWith(ph);
  }, true);

  resumeJobs();
  installTooltips();
  window.addEventListener("hashchange", route);
  route();
}

init();
