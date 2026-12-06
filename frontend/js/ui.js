// Shared UI helpers: safe HTML templates, price formatting, product cards, toasts.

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
  return typeof url === "string" && (/^\/(?!\/)/.test(url) || url.startsWith("https://"));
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

export const SHOE_SVG = `<svg viewBox="0 0 64 32" fill="currentColor" aria-hidden="true" class="w-full">
  <path d="M3 22.5c0-3.2 1.2-6.3 3.3-8.6l3.9-.8 5.6-5.9c1.2-1.2 3.1-1.3 4.3-.1l2.9 2.8c2.1 2 4.9 3.1 7.8 3.1h5.8c6.4 0 12.5 2 16.6 5.2 2.8 2.2 4.8 4.4 4.8 6.6v2.2H3v-4.5z"/>
  <rect x="3" y="27" width="58" height="3.2" rx="1.6" opacity=".55"/>
  <path d="M20 11.5l3 3M23.5 9.5l3 3M27 13l2.4 2.4" stroke="white" stroke-opacity=".7" stroke-width="1.3" stroke-linecap="round"/>
</svg>`;

// Products without a photo get a colored tile with a shoe icon.
const TINTS = [
  "bg-orange-100 text-orange-900/80",
  "bg-stone-200 text-stone-800/80",
  "bg-sky-100 text-sky-900/80",
  "bg-emerald-100 text-emerald-900/80",
  "bg-amber-100 text-amber-900/80",
  "bg-rose-100 text-rose-900/80",
];

export function productImage(product, extraClasses = "") {
  if (isSafeImageUrl(product.image_url)) {
    return html`<img src="${product.image_url}" alt="${product.name}" loading="lazy"
      class="h-full w-full object-cover ${extraClasses}">`;
  }
  const tint = TINTS[product.id % TINTS.length];
  return html`<div role="img" aria-label="${product.name}"
      class="flex h-full w-full items-center justify-center ${tint} ${extraClasses}">
      <span class="w-3/5">${raw(SHOE_SVG)}</span>
    </div>`;
}

export function productUrl(product) {
  return `/product.html?slug=${encodeURIComponent(product.slug)}`;
}

export function productCard(product) {
  const colorText = `${product.colors.length} color${product.colors.length === 1 ? "" : "s"}`;
  return html`
    <a href="${productUrl(product)}" class="group block">
      <div class="relative aspect-square overflow-hidden rounded-2xl">
        ${productImage(product, "transition duration-300 group-hover:scale-105")}
        ${!product.in_stock &&
        html`<span class="absolute left-3 top-3 rounded-full bg-stone-900 px-3 py-1 text-xs font-medium text-white">Sold out</span>`}
      </div>
      <div class="mt-3 flex items-start justify-between gap-3">
        <div>
          <p class="text-xs uppercase tracking-wider text-stone-500">${product.category.name}</p>
          <h3 class="font-medium group-hover:underline">${product.name}</h3>
        </div>
        <p class="font-semibold whitespace-nowrap">${formatPrice(product.price)}</p>
      </div>
      <p class="mt-1 text-sm text-stone-500">${colorText}</p>
    </a>`;
}

/** Grey placeholder boxes shown while products load. */
export function productCardSkeleton(count = 4) {
  return html`${Array.from({ length: count }, () => html`
    <div class="animate-pulse">
      <div class="aspect-square rounded-2xl bg-stone-200"></div>
      <div class="mt-3 h-4 w-2/3 rounded bg-stone-200"></div>
      <div class="mt-2 h-4 w-1/3 rounded bg-stone-200"></div>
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

// ---------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------

const STATUS_STYLES = {
  pending: "bg-amber-100 text-amber-900",
  paid: "bg-emerald-100 text-emerald-900",
  shipped: "bg-sky-100 text-sky-900",
  cancelled: "bg-stone-200 text-stone-600",
};

const STATUS_LABELS = {
  pending: "Awaiting payment",
  paid: "Paid",
  shipped: "Shipped",
  cancelled: "Cancelled",
};

export function statusBadge(status) {
  return html`<span class="inline-block rounded-full px-3 py-1 text-xs font-semibold ${STATUS_STYLES[status] ?? ""}">${STATUS_LABELS[status] ?? status}</span>`;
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
  const colors = { info: "bg-stone-900", success: "bg-emerald-700", error: "bg-red-700" };
  const toast = document.createElement("div");
  toast.setAttribute("role", "status");
  toast.className = `fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full px-5 py-3 text-sm text-white shadow-lg ${colors[type] ?? colors.info}`;
  toast.textContent = message;
  document.body.append(toast);
  setTimeout(() => toast.remove(), 3500);
}

/** A friendly error box (used when the API can't be reached). */
export function errorBox(message) {
  return html`<div class="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">${message}</div>`;
}
