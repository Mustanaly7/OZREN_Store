// Shared UI helpers: safe HTML templates, price formatting, product cards, toasts.

import { API_BASE } from "./config.js";

// ---------------------------------------------------------------------
// Safe HTML templates
// ---------------------------------------------------------------------
// We build HTML from API data (product names, descriptions...). If we pasted
// that data straight into innerHTML, a product named "<img onerror=...>" could
// run code in the page (an XSS attack). The `html` tag below escapes every
// ${value} automatically. Nested html`...` results are trusted and kept as-is.
//
//   el.innerHTML = html`<h1>${product.name}</h1>`;

class SafeHtml {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderValue(value) {
  if (value === null || value === undefined || value === false) return "";
  if (Array.isArray(value)) return value.map(renderValue).join("");
  if (value instanceof SafeHtml) return value.value;
  return escapeHtml(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((value, i) => {
    out += renderValue(value) + strings[i + 1];
  });
  return new SafeHtml(out);
}

/** Mark a string we wrote ourselves (like an SVG icon) as safe. Never use on API data. */
export function raw(trustedString) {
  return new SafeHtml(trustedString);
}

// ---------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------

const priceFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** The API sends prices as exact strings like "129.99". */
export function formatPrice(value) {
  return priceFormat.format(Number(value));
}

/** Only allow relative "/media/..." paths or https:// links as image sources. */
function isSafeImageUrl(url) {
  // "/\evil.com" is treated by browsers like "//evil.com" (another site), so block both.
  return typeof url === "string" && (/^\/(?![/\\])/.test(url) || url.startsWith("https://"));
}

/**
 * Where to go after login. Only same-site paths like "/checkout.html" are allowed,
 * so a link like login.html?next=https://evil.com can't send users elsewhere.
 */
export function safeNextUrl(next, fallback = "/") {
  if (typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")) {
    return next;
  }
  return fallback;
}

// ---------------------------------------------------------------------
// Product visuals
// ---------------------------------------------------------------------

// An OZREN sneaker (side view, toe on the right). Its colors come from CSS
// variables, so one drawing serves every tile and the big hero shoe:
//   --upper (default: currentColor), --sole, --midsole, --accent
export const SHOE_SVG = `<svg viewBox="0 0 240 116" aria-hidden="true" class="w-full overflow-visible">
  <path style="fill:var(--sole,currentColor)" d="M12 92H214c10 0 16 4 16 9v2c0 4-3 6-8 6H20c-5 0-8-3-8-8z"/>
  <path d="M34 103v6M50 103v6M66 103v6M82 103v6M98 103v6M114 103v6M130 103v6M146 103v6M162 103v6M178 103v6M194 103v6M210 103v6" stroke="#000" stroke-opacity=".22" stroke-width="2"/>
  <path style="fill:var(--midsole,#fff)" d="M14 80H206c12 0 22 6 22 14H14z"/>
  <path style="fill:var(--upper,currentColor)" d="M18 82C14 62 16 42 27 29c8 5 21 13 35 17 8-4 15-12 23-18 6-3 11-1 13 4 14 12 32 22 54 26 26 4 54 6 70 18 5 4 7 7 5 8z"/>
  <path fill="#000" fill-opacity=".2" d="M18 82C14 62 16 42 27 29c6 4 13 8 20 11-3 14-2 30 5 42z"/>
  <path fill="#000" fill-opacity=".2" d="M176 62.5c24 1.5 38 6.5 46 13.5 5 4 7 7 5 8h-49c-3-8-4-16-2-21.5z"/>
  <path fill="#000" fill-opacity=".35" d="M27 29c8 5 21 13 35 17 8-4 15-12 23-18-5 8-13 18-23 22-14-3-26-10-35-21z"/>
  <path style="fill:var(--accent,#fff)" fill-opacity=".92" d="M56 77c36-13 82-15 128-7l-2 7c-46-7-86-5-122 6z"/>
  <path style="fill:var(--accent,#fff)" d="M22 36c1-8 6-13 11-12l-3 11z"/>
  <path d="M103 43l8-6M116 50l8-6M129 56l8-5M142 60l8-4" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
  <path d="M18 86H224" stroke="#000" stroke-opacity=".22" stroke-dasharray="3 3"/>
</svg>`;

// Products without a photo get a tile in one of these OZREN tones.
const TINTS = [
  "bg-[#e7ddcc] text-suede",
  "bg-[#d6dacb] text-[#3f4a36]",
  "bg-volt text-asphalt",
  "bg-[#cfd5da] text-[#2e3c48]",
  "bg-[#e6cdb6] text-[#6b4426]",
  "bg-graphite text-chalk",
];

export function productImage(product, extraClasses = "") {
  if (isSafeImageUrl(product.image_url)) {
    // Uploaded photos ("/media/...") live on the API server, not on Live Server.
    const src = product.image_url.startsWith("/") ? API_BASE + product.image_url : product.image_url;
    return html`<img src="${src}" alt="${product.name}" loading="lazy"
      class="h-full w-full object-cover ${extraClasses}">`;
  }
  const tint = TINTS[product.id % TINTS.length];
  return html`<div role="img" aria-label="${product.name}"
      class="flex h-full w-full items-center justify-center ${tint} ${extraClasses}">
      <span class="w-[72%] -rotate-6">${raw(SHOE_SVG)}</span>
    </div>`;
}

export function productUrl(product) {
  return `/product.html?slug=${encodeURIComponent(product.slug)}`;
}

export function productCard(product) {
  const colorText = `${product.colors.length} color${product.colors.length === 1 ? "" : "s"}`;
  // On phones the card is narrow, so the price tag is smaller (it shouldn't cover the shoe),
  // and the name is cut at two lines, so one long name can't make its card much taller.
  return html`
    <a href="${productUrl(product)}" class="group block rounded-[1.25rem] sm:rounded-[1.75rem]">
      <div class="relative aspect-[4/5] overflow-hidden rounded-[1.25rem] sm:rounded-[1.75rem]">
        ${productImage(product)}
        ${!product.in_stock &&
        html`<span class="absolute left-2.5 top-2.5 rounded-full bg-asphalt px-2.5 py-0.5 text-xs font-medium text-chalk sm:left-4 sm:top-4 sm:px-3 sm:py-1">Sold out</span>`}
        <span class="absolute bottom-2.5 right-2.5 rounded-full bg-chalk px-2.5 py-0.5 text-xs font-semibold text-asphalt shadow-sm sm:bottom-4 sm:right-4 sm:px-3 sm:py-1 sm:text-sm">${formatPrice(product.price)}</span>
      </div>
      <h3 class="mt-3 line-clamp-2 font-display text-lg uppercase leading-tight tracking-wide group-hover:underline sm:mt-4 sm:text-xl" title="${product.name}">${product.name}</h3>
      <p class="mt-0.5 text-xs opacity-60 sm:text-sm">${product.category.name}, ${colorText}</p>
    </a>`;
}

/** Placeholder boxes shown while products load (work on light and dark pages). */
export function productCardSkeleton(count = 4) {
  return html`${Array.from({ length: count }, () => html`
    <div class="animate-pulse">
      <div class="aspect-[4/5] rounded-[1.25rem] bg-current opacity-10 sm:rounded-[1.75rem]"></div>
      <div class="mt-4 h-5 w-2/3 rounded bg-current opacity-10"></div>
      <div class="mt-2 h-4 w-1/3 rounded bg-current opacity-10"></div>
    </div>`)}`;
}

// Color names from the catalog -> swatch colors for the UI.
const COLOR_HEX = {
  black: "#1c1917",
  white: "#ffffff",
  grey: "#a8a29e",
  gray: "#a8a29e",
  navy: "#1e3a8a",
  brown: "#78350f",
  tan: "#d2b48c",
  olive: "#556b2f",
  red: "#b91c1c",
  blue: "#2563eb",
  green: "#15803d",
};

export function colorHex(name) {
  return COLOR_HEX[String(name).toLowerCase()] ?? "#d6d3d1";
}

/** A thin light ring drawn inside a color swatch, so a black swatch still shows on our dark pages. */
export const SWATCH_OUTLINE = "shadow-[inset_0_0_0_1px_rgb(241_238_230/0.35)]";

// ---------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------

// "dark" for the shop pages, "light" for the white admin pages.
const STATUS_STYLES = {
  dark: {
    pending: "bg-volt text-asphalt",
    paid: "bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-400/30",
    shipped: "bg-chalk text-asphalt",
    cancelled: "bg-chalk/10 text-chalk/60",
  },
  light: {
    pending: "bg-amber-100 text-amber-900",
    paid: "bg-emerald-100 text-emerald-800",
    shipped: "bg-sky-100 text-sky-800",
    cancelled: "bg-stone-200 text-stone-600",
  },
};

const STATUS_LABELS = {
  pending: "Awaiting payment",
  paid: "Paid",
  shipped: "Shipped",
  cancelled: "Cancelled",
};

export function statusBadge(status, theme = "dark") {
  return html`<span class="inline-block whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${STATUS_STYLES[theme][status] ?? ""}">${STATUS_LABELS[status] ?? status}</span>`;
}

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

export function formatDate(isoString) {
  return isoString ? dateFormat.format(new Date(isoString)) : "";
}

// ---------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------

/** A small message that pops up at the bottom of the screen for a few seconds. */
export function showToast(message, type = "info") {
  const colors = { info: "bg-chalk text-asphalt", success: "bg-volt text-asphalt", error: "bg-red-600 text-white" };
  const toast = document.createElement("div");
  toast.setAttribute("role", "status");
  // w-max + max-w: as wide as the message needs, but never wider than the screen.
  // On phones it sits higher, above the product page's "Add to cart" bar.
  toast.className = `fixed bottom-24 left-1/2 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-3xl px-5 py-3 text-center text-sm font-medium shadow-lg md:bottom-6 ${colors[type] ?? colors.info}`;
  toast.textContent = message;
  document.body.append(toast);
  setTimeout(() => toast.remove(), 3500);
}

/** A friendly error box (used when the API can't be reached). theme: "dark" (shop) or "light" (admin). */
export function errorBox(message, theme = "dark") {
  const colors = theme === "light" ? "border-red-200 bg-red-50 text-red-800" : "border-red-500/30 bg-red-500/15 text-red-300";
  return html`<div class="rounded-2xl border p-4 text-sm ${colors}">${message}</div>`;
}
