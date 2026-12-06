// Home page: hero, category tiles, newest products.

import { catalog } from "../api.js";
import { initLayout } from "../layout.js";
import { errorBox, html, productCard, productCardSkeleton, raw, SHOE_SVG } from "../ui.js";

const CATEGORY_STYLES = [
  "bg-orange-100 hover:bg-orange-200",
  "bg-sky-100 hover:bg-sky-200",
  "bg-amber-100 hover:bg-amber-200",
  "bg-stone-200 hover:bg-stone-300",
];

async function loadCategories() {
  const grid = document.getElementById("category-grid");
  try {
    const categories = await catalog.categories();
    grid.innerHTML = html`${categories.map((c, i) => html`
      <a href="/shop.html?category=${encodeURIComponent(c.slug)}"
         class="flex min-h-36 flex-col justify-between rounded-2xl p-5 transition ${CATEGORY_STYLES[i % CATEGORY_STYLES.length]}">
        <span class="text-lg font-bold">${c.name}</span>
        <span class="text-sm text-stone-600">${c.description ?? ""}</span>
      </a>`)}`;
  } catch {
    grid.innerHTML = errorBox("Could not load categories.");
  }
}

async function loadNewArrivals() {
  const grid = document.getElementById("new-arrivals");
  grid.innerHTML = productCardSkeleton(4);
  try {
    const page = await catalog.products({ sort: "newest", page_size: 4 });
    grid.innerHTML = html`${page.items.map(productCard)}`;
  } catch {
    grid.innerHTML = errorBox("Could not load products. Is the server running?");
  }
}

document.getElementById("hero-shoe").innerHTML = raw(SHOE_SVG);
initLayout();
loadCategories();
loadNewArrivals();
