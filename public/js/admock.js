// Renders an ad as people saw it: a Meta feed post or a TikTok video.
import { esc, icon, videoSrc } from "./util.js";

const CTA_TEXT = {
  SHOP_NOW: "Shop now", LEARN_MORE: "Learn more", SIGN_UP: "Sign up", BOOK_TRAVEL: "Book now", BOOK_NOW: "Book now",
  CONTACT_US: "Contact us", DOWNLOAD: "Download", GET_OFFER: "Get offer", ORDER_NOW: "Order now", SUBSCRIBE: "Subscribe",
  WATCH_MORE: "Watch more", APPLY_NOW: "Apply now", GET_QUOTE: "Get quote", SEND_MESSAGE: "Send message", BUY_NOW: "Buy now",
  NO_BUTTON: "", MESSAGE_PAGE: "Send message", WHATSAPP_MESSAGE: "Send WhatsApp message",
};
export const ctaText = (cta) => (cta in CTA_TEXT ? CTA_TEXT[cta] : cta ? cta.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : "");

const domainOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

// ad: normalised ad; brand: display name for the advertiser.
export function adMock(ad, brand) {
  const name = brand || ad.brandName || ad.accountName || "";
  const alt = `${ad.platformLabel} ad by ${name}: ${ad.body || ad.adName}`.slice(0, 300);
  const img = ad.thumbnailUrl
    ? `<img src="${esc(ad.thumbnailUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback>`
    : "";

  if (ad.platform === "ttads") {
    return `
      <div class="tt-post" role="group" aria-label="${esc(alt)}" data-tt="${esc(ad.playableVideoUrl && ad._key ? videoSrc(ad._key) : "")}">
        ${img}
        <button type="button" class="play" data-play-tt aria-label="Play video"><span>${icon.play(22)}</span></button>
        <div class="tt-overlay">
          <b>@${esc(name.toLowerCase().replace(/[^a-z0-9.]+/g, ""))} <span style="font-weight:400;opacity:.8">· Sponsored</span></b>
          ${ad.body ? `<p>${esc(ad.body)}</p>` : ""}
          <span class="tt-cta">${esc(ctaText(ad.cta) || "Learn more")}</span>
        </div>
      </div>`;
  }
  const cta = ctaText(ad.cta);
  return `
    <div class="fb-post" role="group" aria-label="${esc(alt)}">
      <div class="fb-head">
        <span class="avatar" aria-hidden="true">${esc(name.slice(0, 1).toUpperCase())}</span>
        <span class="who"><b>${esc(name)}</b><span>Sponsored</span></span>
      </div>
      ${ad.body ? `<p class="fb-copy">${esc(ad.body)}</p>` : ""}
      <button type="button" class="fb-media" ${ad.format === "video" && ad.playableVideoUrl && ad._key ? `data-play-fb="${esc(videoSrc(ad._key))}" data-fallback-url="${esc(ad.previewUrl || "")}"` : `data-open-ad="${esc(ad._key || "")}"`} aria-label="${ad.format === "video" ? "Play video" : "Open ad"}">
        ${img || `<div class="ph">${ad.format === "video" ? icon.video() : icon.image()}</div>`}
        ${ad.format === "video" ? `<span class="play"><span>${icon.play()}</span></span>` : ""}
      </button>
      ${ad.headline || cta || ad.landingUrl ? `
      <div class="fb-foot">
        <span style="display:flex;flex-direction:column;min-width:0">
          <span class="dom">${esc(domainOf(ad.landingUrl))}</span>
          <span class="hl">${esc(ad.headline || "")}</span>
        </span>
        ${cta ? `<span class="fb-cta">${esc(cta)}</span>` : ""}
      </div>` : ""}
    </div>`;
}

// Swap a TikTok cover for its video when played. Call once on a container.
export function wireAdMocks(root, onOpen) {
  root.addEventListener("click", (e) => {
    const play = e.target.closest("[data-play-tt]");
    if (play) {
      const box = play.closest(".tt-post");
      const src = box.dataset.tt;
      if (src) {
        play.remove();
        const v = document.createElement("video");
        Object.assign(v, { src, controls: true, autoplay: true, playsInline: true });
        v.dataset.mcVideo = "";
        box.prepend(v);
        box.querySelector(".tt-overlay")?.remove();
      } else if (onOpen) onOpen(box.closest("[data-key]")?.dataset.key);
      return;
    }
    const fb = e.target.closest("[data-play-fb]");
    if (fb) {
      const v = document.createElement("video");
      Object.assign(v, { src: fb.dataset.playFb, controls: true, autoplay: true, playsInline: true });
      v.dataset.mcVideo = "";
      v.dataset.fallbackUrl = fb.dataset.fallbackUrl || "";
      v.style.cssText = "width:100%;display:block;max-height:480px;background:#000";
      fb.replaceWith(v);
      return;
    }
    const open = e.target.closest("[data-open-ad]");
    if (open && onOpen) onOpen(open.dataset.openAd || open.closest("[data-key]")?.dataset.key);
  });
  // Expired CDN links: show a plain placeholder instead of a broken image.
  root.addEventListener("error", (e) => {
    if (e.target.matches?.("img[data-fallback]")) {
      const ph = document.createElement("div");
      ph.className = "ph";
      ph.style.cssText = "aspect-ratio:1;display:grid;place-items:center;color:#64748b;font-size:12px;padding:10px;text-align:center";
      ph.textContent = "Preview link expired. Refresh to load it again.";
      e.target.replaceWith(ph);
    }
  }, true);
}
