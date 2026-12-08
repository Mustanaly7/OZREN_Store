// Header and footer shared by every shop page.
//
// Each page has <div id="site-header"></div> and <div id="site-footer"></div>.
// Its page script calls `await initLayout()`, which draws both and returns
// the logged-in user (or null) so the page can use it too.

import { auth, catalog } from "./api.js";
import { initCart, selectItemCount, store } from "./store.js";
import { html, showToast } from "./ui.js";

const SEARCH_ICON = html`<svg class="h-[18px] w-[18px]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="9" r="6"/><path d="m14 14 4 4" stroke-linecap="round"/></svg>`;
const BAG_ICON = html`<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2" stroke-linecap="round"/></svg>`;
const USER_ICON = html`<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>`;
const MENU_ICON = html`<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10"/></svg>`;
const CLOSE_ICON = html`<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`;

// Round outlined icon buttons on the right of the header.
const ICON_BUTTON = "relative grid h-11 w-11 place-items-center rounded-full border border-chalk/30 bg-asphalt/20 text-chalk backdrop-blur hover:border-chalk/70";

/** Update the little number on the cart icon. Runs on every change to the Redux cart (see initLayout). */
function updateCartBadge(count) {
  const badge = document.getElementById("cart-count");
  if (!badge) return;
  badge.textContent = count > 99 ? "99+" : String(count);
  badge.classList.toggle("hidden", count === 0);
  document.getElementById("cart-link")?.setAttribute("aria-label", `Cart, ${count} item${count === 1 ? "" : "s"}`);
}

function cartLink() {
  return html`
    <a id="cart-link" href="/cart.html" class="${ICON_BUTTON}" aria-label="Cart">
      ${BAG_ICON}
      <span id="cart-count" class="absolute -right-1 -top-1 hidden min-w-5 rounded-full bg-volt px-1 text-center text-xs font-semibold leading-5 text-asphalt">0</span>
    </a>`;
}

function accountMenu(user) {
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return html`
      <a href="/login.html?next=${next}" class="hidden text-sm font-medium text-chalk/80 hover:text-chalk sm:block">Log in</a>
      <a href="/login.html?next=${next}" class="${ICON_BUTTON}" aria-label="Log in or create an account">${USER_ICON}</a>`;
  }
  // <details> gives us an open/close menu without any extra JavaScript.
  const initial = user.full_name.trim().charAt(0).toUpperCase() || "?";
  return html`
    <details class="relative" id="account-menu">
      <summary class="${ICON_BUTTON} cursor-pointer list-none font-semibold [&::-webkit-details-marker]:hidden" aria-label="Your account">${initial}</summary>
      <div class="absolute right-0 mt-3 w-56 rounded-2xl bg-chalk p-2 text-sm text-asphalt shadow-xl">
        <p class="truncate px-3 py-2 text-asphalt/60">${user.email}</p>
        <a href="/orders.html" class="block rounded-xl px-3 py-2 font-medium hover:bg-asphalt/5">My orders</a>
        ${user.role === "admin" && html`<a href="/admin/" class="block rounded-xl px-3 py-2 font-medium hover:bg-asphalt/5">Admin dashboard</a>`}
        <button type="button" data-logout class="block w-full rounded-xl px-3 py-2 text-left font-medium hover:bg-asphalt/5">Log out</button>
      </div>
    </details>`;
}

const NAV_ACTIVE = "bg-chalk text-asphalt";
const NAV_INACTIVE = "text-chalk/70 hover:text-chalk";

/**
 * Highlight the matching category pill in the header ("" = "Shop", i.e. all shoes).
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
  // The same links in the phone menu: the current one is yellow.
  for (const link of document.querySelectorAll("[data-menu-category]")) {
    const active = link.dataset.menuCategory === slug;
    link.classList.toggle("text-volt", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

/**
 * The phone/tablet menu: a panel that slides in from the right.
 * It's a <dialog>, so the browser handles the hard parts for us: Esc closes it,
 * keyboard focus stays inside while it's open, and the page behind can't be clicked.
 * (On large screens the pills in the header are shown instead.)
 */
function mobileMenu(user, categories, onHome) {
  const next = encodeURIComponent(location.pathname + location.search);
  const link = (href, label, slug, active = false) => html`
    <li><a href="${href}" ${slug !== undefined ? html`data-menu-category="${slug}"` : ""} ${active ? "aria-current=page" : ""}
      class="block py-1.5 font-display text-4xl uppercase leading-tight hover:text-volt ${active ? "text-volt" : ""}">${label}</a></li>`;

  const account = user
    ? html`
      <p class="truncate text-chalk/60">${user.email}</p>
      <a href="/orders.html" class="block font-medium hover:text-volt">My orders</a>
      ${user.role === "admin" && html`<a href="/admin/" class="block font-medium hover:text-volt">Admin dashboard</a>`}
      <button type="button" data-logout class="block font-medium hover:text-volt">Log out</button>`
    : html`
      <a href="/login.html?next=${next}" class="block rounded-full bg-chalk py-3 text-center font-semibold text-asphalt hover:bg-volt">Log in</a>
      <a href="/signup.html?next=${next}" class="block rounded-full border border-chalk/30 py-3 text-center font-semibold hover:border-chalk">Create an account</a>`;

  return html`
    <dialog id="mobile-menu" aria-label="Menu"
      class="m-0 ml-auto h-dvh max-h-none w-[min(22rem,100%)] max-w-none bg-asphalt p-0 text-chalk backdrop:bg-black/60 backdrop:backdrop-blur-sm">
      <div class="flex min-h-full flex-col px-6 pb-8 pt-4">
        <div class="flex items-center justify-between">
          <a href="/" class="font-display text-[1.7rem] leading-none tracking-[0.06em]">OZREN</a>
          <button type="button" data-close-menu class="${ICON_BUTTON}" aria-label="Close menu">${CLOSE_ICON}</button>
        </div>
        <nav class="mt-10" aria-label="Main">
          <ul>
            ${link("/", "Home", undefined, onHome)}
            ${link("/shop.html", "All shoes", "")}
            <li><a href="/shop.html?sort=newest" class="flex items-center gap-3 py-1.5 font-display text-4xl uppercase leading-tight hover:text-volt">
              New in <span class="rounded-full bg-volt px-2 font-sans text-xs font-semibold normal-case leading-5 text-asphalt">New</span></a></li>
          </ul>
          <p class="mt-8 font-condensed text-xs uppercase tracking-[0.2em] text-chalk/50">Categories</p>
          <ul class="mt-2">
            ${categories.map((c) => link(`/shop.html?category=${encodeURIComponent(c.slug)}`, c.name, c.slug))}
          </ul>
        </nav>
        <div class="mt-auto space-y-3 border-t border-chalk/10 pt-6 text-sm">${account}</div>
      </div>
    </dialog>`;
}

function renderHeader(user, categories) {
  const params = new URLSearchParams(location.search);
  const onHome = location.pathname === "/" || location.pathname === "/index.html";
  const onShop = location.pathname === "/shop.html";
  const query = onShop ? params.get("q") ?? "" : "";
  // The home page sets <body data-header="overlay">: the header then floats,
  // see-through, on top of the hero photo instead of being a solid bar.
  const overlay = document.body.dataset.header === "overlay";
  const headerClasses = overlay
    ? "absolute inset-x-0 top-0 z-40 text-chalk"
    : "sticky top-0 z-40 bg-asphalt/95 text-chalk backdrop-blur";

  const pill = (href, label, slug, active = false) => html`
    <a href="${href}" ${slug !== undefined ? html`data-nav-category="${slug}"` : ""} ${active ? "aria-current=page" : ""}
      class="whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors ${active ? NAV_ACTIVE : NAV_INACTIVE}">${label}</a>`;
  const pills = html`
    ${pill("/", "Home", undefined, onHome)}
    ${pill("/shop.html", "Shop", "")}
    <a href="/shop.html?sort=newest" class="relative whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors ${NAV_INACTIVE}">
      New in<span class="absolute -top-1.5 right-0 rounded-full bg-volt px-1.5 text-[0.6rem] font-semibold leading-4 text-asphalt">New</span>
    </a>
    ${categories.map((c) => pill(`/shop.html?category=${encodeURIComponent(c.slug)}`, c.name, c.slug))}`;

  document.getElementById("site-header").innerHTML = html`
    <header class="${headerClasses}">
      <div class="mx-auto flex max-w-[90rem] items-center gap-3 px-4 py-4 sm:px-6">
        <a href="/" class="font-display text-[1.7rem] leading-none tracking-[0.06em]">OZREN</a>

        <nav class="mx-auto hidden items-center gap-1 rounded-full border border-chalk/20 bg-asphalt/30 p-1 backdrop-blur lg:flex" aria-label="Main">${pills}</nav>

        <div class="ml-auto flex items-center gap-2 lg:ml-0">
          <button id="search-toggle" type="button" class="${ICON_BUTTON}" aria-label="Search shoes" aria-expanded="${query ? "true" : "false"}" aria-controls="search-row">${SEARCH_ICON}</button>
          ${cartLink()}
          ${accountMenu(user)}
          <button id="menu-toggle" type="button" class="${ICON_BUTTON} lg:hidden" aria-label="Open menu" aria-haspopup="dialog" aria-controls="mobile-menu">${MENU_ICON}</button>
        </div>
      </div>

      <form id="search-row" action="/shop.html" role="search" class="${query ? "" : "hidden"} mx-auto max-w-[90rem] px-4 pb-4 sm:px-6">
        <label class="block">
          <span class="sr-only">Search shoes</span>
          <input name="q" type="search" placeholder="Search shoes, e.g. trail or leather" value="${query}"
            class="w-full rounded-full border border-chalk/20 bg-graphite px-5 py-3 text-sm text-chalk placeholder:text-chalk/40 outline-none focus:border-volt">
        </label>
      </form>
    </header>
    ${mobileMenu(user, categories, onHome)}`;

  if (onShop) highlightCategory(params.get("category") ?? "");

  // Phone menu: open with the ☰ button; close with the X, Esc (built in), or a tap on
  // the dimmed page beside it (that tap lands on the <dialog> itself, not its contents).
  const menu = document.getElementById("mobile-menu");
  document.getElementById("menu-toggle").addEventListener("click", () => menu.showModal());
  menu.addEventListener("click", (event) => {
    if (event.target === menu || event.target.closest("[data-close-menu]")) menu.close();
  });
  // If the screen is rotated or resized to desktop width, the pills take over.
  matchMedia("(min-width: 64rem)").addEventListener("change", (event) => {
    if (event.matches) menu.close();
  });

  document.getElementById("search-toggle").addEventListener("click", (event) => {
    const row = document.getElementById("search-row");
    const opening = row.classList.toggle("hidden") === false;
    event.currentTarget.setAttribute("aria-expanded", String(opening));
    if (opening) row.querySelector("input").focus();
  });

  // Close the account menu when clicking anywhere else.
  document.addEventListener("click", (event) => {
    const menu = document.getElementById("account-menu");
    if (menu?.open && !menu.contains(event.target)) menu.open = false;
  });

  // "Log out" appears twice: in the account dropdown and in the phone menu.
  for (const button of document.querySelectorAll("[data-logout]")) {
    button.addEventListener("click", async () => {
      try {
        await auth.logout();
        location.href = "/";
      } catch {
        showToast("Could not log out. Please try again.", "error");
      }
    });
  }
}

function renderFooter(categories) {
  document.getElementById("site-footer").innerHTML = html`
    <footer class="mt-24 overflow-hidden bg-asphalt text-chalk">
      <div class="mx-auto grid max-w-[90rem] grid-cols-2 gap-10 px-4 pt-16 sm:grid-cols-3 sm:px-6">
        <div class="col-span-2 sm:col-span-1">
          <p class="max-w-xs text-sm text-chalk/60">Running, casual, boots and formal shoes in EU sizes 36 to 46. Free shipping and 30-day returns on every order.</p>
        </div>
        <nav aria-label="Shop">
          <p class="text-sm font-semibold">Shop</p>
          <ul class="mt-3 space-y-2 text-sm text-chalk/60">
            <li><a href="/shop.html" class="hover:text-chalk">All shoes</a></li>
            ${categories.map((c) => html`<li><a href="/shop.html?category=${encodeURIComponent(c.slug)}" class="hover:text-chalk">${c.name}</a></li>`)}
          </ul>
        </nav>
        <nav aria-label="Your account">
          <p class="text-sm font-semibold">Your account</p>
          <ul class="mt-3 space-y-2 text-sm text-chalk/60">
            <li><a href="/cart.html" class="hover:text-chalk">Cart</a></li>
            <li><a href="/orders.html" class="hover:text-chalk">My orders</a></li>
          </ul>
        </nav>
      </div>
      <p class="mx-auto mt-12 max-w-[90rem] px-4 text-xs text-chalk/40 sm:px-6">© ${new Date().getFullYear()} OZREN. A portfolio project.</p>
      <p aria-hidden="true" class="text-outline -mb-[0.18em] select-none text-center font-display text-[24vw] leading-none">OZREN</p>
    </footer>`;
}

export async function initLayout() {
  // Load the user and the categories at the same time (in parallel).
  const [user, categories] = await Promise.all([
    auth.me().catch(() => null),
    catalog.categories().catch(() => []),
  ]);
  renderHeader(user, categories);
  renderFooter(categories);

  // The badge follows the Redux cart: whenever any code changes the cart,
  // this subscriber redraws the number. Pages never update the badge themselves.
  const showCount = () => updateCartBadge(selectItemCount(store.getState()));
  store.subscribe(showCount);
  showCount();

  // Logged in? Load the saved cart from the server (merging any guest cart first).
  // Not awaited on purpose: the page draws right away, and the badge updates
  // by itself when the cart arrives.
  initCart(user);
  return user;
}
