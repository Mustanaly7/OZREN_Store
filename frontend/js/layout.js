// Header and footer shared by every shop page.
//
// Each page has <div id="site-header"></div> and <div id="site-footer"></div>.
// Its page script calls `await initLayout()`, which draws both and returns
// the logged-in user (or null) so the page can use it too.

import { auth, cart, catalog } from "./api.js";
import { html, showToast } from "./ui.js";

const SEARCH_ICON = html`<svg class="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="9" r="6"/><path d="m14 14 4 4" stroke-linecap="round"/></svg>`;
const BAG_ICON = html`<svg class="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2" stroke-linecap="round"/></svg>`;

/** Update the little number on the cart icon. Pages call this after changing the cart. */
export function updateCartBadge(count) {
  const badge = document.getElementById("cart-count");
  if (!badge) return;
  badge.textContent = count > 99 ? "99+" : String(count);
  badge.classList.toggle("hidden", count === 0);
  document.getElementById("cart-link")?.setAttribute("aria-label", `Cart, ${count} item${count === 1 ? "" : "s"}`);
}

function cartLink() {
  return html`
    <a id="cart-link" href="/cart.html" class="relative rounded-full p-2 hover:bg-stone-100" aria-label="Cart">
      ${BAG_ICON}
      <span id="cart-count" class="absolute -right-0.5 -top-0.5 hidden min-w-5 rounded-full bg-orange-600 px-1 text-center text-xs font-bold leading-5 text-white">0</span>
    </a>`;
}

function accountLinks(user) {
  if (user) {
    const firstName = user.full_name.split(" ")[0];
    return html`
      <span class="hidden text-sm text-stone-600 lg:inline">Hi, ${firstName}</span>
      ${user.role === "admin" && html`<a href="/admin/" class="text-sm font-medium text-orange-700 hover:underline">Admin</a>`}
      <a href="/orders.html" class="text-sm font-medium hover:underline">My orders</a>
      <button id="logout-btn" class="rounded-full border border-stone-300 px-4 py-2 text-sm font-medium hover:bg-stone-100">
        Log out
      </button>`;
  }
  const here = location.pathname + location.search;
  const next = encodeURIComponent(here);
  return html`
    <a href="/login.html?next=${next}" class="text-sm font-medium hover:underline">Log in</a>
    <a href="/signup.html?next=${next}" class="rounded-full bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700">
      Sign up
    </a>`;
}

const NAV_ACTIVE = "border-orange-600 text-stone-900";
const NAV_INACTIVE = "border-transparent text-stone-600 hover:text-stone-900";

/**
 * Underline the matching category in the header ("" = "All shoes").
 * The shop page calls this when filters change without reloading the page.
 */
export function highlightCategory(slug) {
  for (const link of document.querySelectorAll("[data-nav-category]")) {
    const active = link.dataset.navCategory === slug;
    link.classList.remove(...(active ? NAV_INACTIVE : NAV_ACTIVE).split(" "));
    link.classList.add(...(active ? NAV_ACTIVE : NAV_INACTIVE).split(" "));
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

function renderHeader(user, categories) {
  const params = new URLSearchParams(location.search);
  const onShop = location.pathname === "/shop.html";
  const activeCategory = onShop ? params.get("category") : null;

  const navLink = (href, label, slug) => html`
    <a href="${href}" data-nav-category="${slug}"
      class="whitespace-nowrap border-b-2 py-3 text-sm font-medium ${NAV_INACTIVE}">${label}</a>`;

  document.getElementById("site-header").innerHTML = html`
    <header class="sticky top-0 z-40 border-b border-stone-200 bg-white/90 backdrop-blur">
      <div class="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 sm:px-6">
        <a href="/" class="text-2xl font-black tracking-[0.2em]">OZREN</a>

        <form action="/shop.html" class="ml-auto hidden max-w-sm flex-1 md:block" role="search">
          <label class="relative block">
            <span class="sr-only">Search shoes</span>
            <span class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-stone-400">${SEARCH_ICON}</span>
            <input name="q" type="search" placeholder="Search shoes…" value="${onShop ? params.get("q") ?? "" : ""}"
              class="w-full rounded-full border border-stone-300 bg-stone-50 py-2 pl-9 pr-4 text-sm outline-none focus:border-stone-900 focus:bg-white">
          </label>
        </form>

        <div class="ml-auto flex items-center gap-3 md:ml-0">${accountLinks(user)}${cartLink()}</div>
      </div>

      <nav class="mx-auto flex max-w-7xl gap-6 overflow-x-auto px-4 sm:px-6 no-scrollbar" aria-label="Categories">
        ${navLink("/shop.html", "All shoes", "")}
        ${categories.map((c) => navLink(`/shop.html?category=${encodeURIComponent(c.slug)}`, c.name, c.slug))}
      </nav>
    </header>`;

  if (onShop) highlightCategory(activeCategory ?? "");

  document.getElementById("logout-btn")?.addEventListener("click", async () => {
    try {
      await auth.logout();
      location.href = "/";
    } catch {
      showToast("Could not log out. Please try again.", "error");
    }
  });
}

function renderFooter() {
  document.getElementById("site-footer").innerHTML = html`
    <footer class="mt-20 border-t border-stone-200 bg-white">
      <div class="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-10 text-sm text-stone-500 sm:flex-row sm:justify-between sm:px-6">
        <p><span class="font-black tracking-[0.2em] text-stone-900">OZREN</span> · Shoes made to move.</p>
        <p>© ${new Date().getFullYear()} OZREN. A portfolio project.</p>
      </div>
    </footer>`;
}

export async function initLayout() {
  // Load the user, categories and cart at the same time (in parallel).
  const [user, categories, currentCart] = await Promise.all([
    auth.me().catch(() => null),
    catalog.categories().catch(() => []),
    cart.get().catch(() => null),
  ]);
  renderHeader(user, categories);
  renderFooter();
  updateCartBadge(currentCart?.item_count ?? 0);
  return user;
}
