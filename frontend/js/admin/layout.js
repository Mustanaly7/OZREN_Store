// Admin layout: checks you're an admin, then draws the sidebar.
//
// Every admin page has <div id="admin-nav"></div> and <main id="admin-main" class="hidden">.
// The page stays hidden until we know the visitor is an admin. (This is only
// for a nice experience; the real protection is require_admin on the server.)

import { auth } from "../api.js";
import { html, showToast } from "../ui.js";

const LINKS = [
  { href: "/admin/", label: "Dashboard", icon: "M3 12l9-8 9 8M5 10v10h14V10" },
  { href: "/admin/orders.html", label: "Orders", icon: "M6 3h12l1 18H5L6 3zm3 5h6" },
  { href: "/admin/products.html", label: "Products", icon: "M3 17c0-2 1-4 3-5l4-1 4-4c1-1 2-1 3 0l2 2c1 1 2 2 4 2v6H3z" },
  { href: "/admin/categories.html", label: "Categories", icon: "M4 6h16M4 12h16M4 18h10" },
];

function isActive(href) {
  const path = location.pathname;
  if (href === "/admin/") return path === "/admin/" || path === "/admin/index.html";
  // product.html (edit page) belongs to "Products"
  if (href === "/admin/products.html") return path === href || path === "/admin/product.html";
  return path === href;
}

function renderNav(user) {
  document.getElementById("admin-nav").innerHTML = html`
    <aside class="flex flex-col gap-6 bg-stone-900 p-4 text-stone-300 lg:sticky lg:top-0 lg:h-screen lg:p-6">
      <div class="flex items-center justify-between lg:block">
        <a href="/admin/" class="block text-xl font-black tracking-[0.2em] text-white">OZREN</a>
        <span class="rounded-full bg-orange-600 px-2 py-0.5 text-xs font-semibold text-white lg:mt-2 lg:inline-block">Admin</span>
      </div>
      <!-- On phones the links wrap onto a second row instead of hiding off-screen. -->
      <nav class="flex flex-wrap gap-1 lg:flex-col" aria-label="Admin">
        ${LINKS.map((link) => html`
          <a href="${link.href}" ${isActive(link.href) ? "aria-current=page" : ""}
            class="flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${isActive(link.href) ? "bg-white/10 text-white" : "hover:bg-white/5 hover:text-white"}">
            <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${link.icon}"/></svg>
            ${link.label}
          </a>`)}
      </nav>
      <div class="mt-auto hidden space-y-3 border-t border-white/10 pt-4 text-sm lg:block">
        <p class="truncate text-stone-400" title="${user.email}">${user.email}</p>
        <a href="/" class="block hover:text-white">← View shop</a>
        <button id="admin-logout" type="button" class="hover:text-white">Log out</button>
      </div>
      <div class="flex gap-4 text-sm lg:hidden">
        <a href="/" class="hover:text-white">View shop</a>
        <button id="admin-logout-mobile" type="button" class="hover:text-white">Log out</button>
      </div>
    </aside>`;

  for (const id of ["admin-logout", "admin-logout-mobile"]) {
    document.getElementById(id)?.addEventListener("click", async () => {
      try {
        await auth.logout();
        location.href = "/admin/login.html";
      } catch {
        showToast("Could not log out", "error");
      }
    });
  }
}

/** Call at the top of every admin page. Returns the admin user. */
export async function requireAdmin() {
  const user = await auth.me().catch(() => null);
  if (!user || user.role !== "admin") {
    const next = encodeURIComponent(location.pathname + location.search);
    location.replace(`/admin/login.html?next=${next}`);
    // Never resolve: the page is navigating away, so nothing else should run.
    return new Promise(() => {});
  }
  renderNav(user);
  document.getElementById("admin-main").classList.remove("hidden");
  return user;
}
