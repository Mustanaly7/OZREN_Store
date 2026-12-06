// Home page: hero, category panels, newest products.
//
// The small facts in the hero (categories, colors, number of styles) come from
// the real catalog, so they stay true when an admin adds or hides products.

import { catalog } from "../api.js";
import { initLayout } from "../layout.js";
import { colorHex, errorBox, html, productCard, productCardSkeleton, raw, SHOE_SVG } from "../ui.js";
// (SHOE_SVG is still used for the category panels; the hero now uses a photo.)

// Each category panel gets its own background and shoe colors (CSS variables used by SHOE_SVG).
const PANEL_STYLES = [
  { panel: "bg-volt text-asphalt", button: "bg-asphalt text-volt", shoe: "--upper:#1b1a18; --sole:#1b1a18; --midsole:#f1eee6; --accent:#f4e225" },
  { panel: "bg-[#e7ddcc] text-asphalt", button: "bg-asphalt text-chalk", shoe: "--upper:#8a5a3b; --sole:#5a3a22; --midsole:#f1eee6; --accent:#f1eee6" },
  { panel: "bg-[#3a3631] text-chalk", button: "bg-chalk text-asphalt", shoe: "--upper:#5f6b52; --sole:#2a2824; --midsole:#d8d2c4; --accent:#f4e225" },
  { panel: "bg-chalk text-asphalt", button: "bg-asphalt text-chalk", shoe: "--upper:#2a2824; --sole:#5a3a22; --midsole:#2a2824; --accent:#8a5a3b" },
];

// ---------------------------------------------------------------------
// Hero
// ---------------------------------------------------------------------

function renderHeroCategories(categories) {
  // The first three categories as pills; the middle one is filled yellow, like a highlight.
  document.getElementById("hero-categories").innerHTML = html`${categories.slice(0, 3).map((c, i) => html`
    <a href="/shop.html?category=${encodeURIComponent(c.slug)}"
      class="rounded-full px-4 py-1.5 text-sm font-medium ${i === 1 ? "bg-volt text-asphalt hover:bg-chalk" : "bg-chalk text-asphalt hover:bg-volt"}">${c.name}</a>`)}`;
}

function renderHeroColors(filters) {
  const colors = filters.colors;
  if (colors.length === 0) return;
  // A few overlapping swatches, then a plain count.
  document.getElementById("hero-swatches").innerHTML = html`${colors.slice(0, 4).map((color) => html`
    <span title="${color}" class="h-10 w-10 rounded-full border-2 border-[#2b2d32]" style="background:${colorHex(color)}"></span>`)}`;
  document.getElementById("hero-colors").innerHTML = html`<span class="font-semibold text-chalk">${colors.length} colors</span><br>sizes 36 to 46`;
}

function renderHeroCount(total) {
  document.getElementById("hero-count").textContent = `${total} ${total === 1 ? "style" : "styles"} in the shop now`;
}

async function loadHeroFacts() {
  const [filters, page] = await Promise.all([
    catalog.filters().catch(() => null),
    catalog.products({ page_size: 1 }).catch(() => null),
  ]);
  if (filters) renderHeroColors(filters);
  if (page) renderHeroCount(page.total);
}

// ---------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------

function categoryPanel(category, index) {
  const style = PANEL_STYLES[index % PANEL_STYLES.length];
  const large = index === 0;
  const wide = index === 3;
  return html`
    <a href="/shop.html?category=${encodeURIComponent(category.slug)}"
      class="group relative flex flex-col justify-between overflow-hidden rounded-[2rem] p-6 sm:p-8 ${style.panel}
        ${large ? "min-h-[26rem] md:col-span-2 md:row-span-2" : wide ? "min-h-[14rem] md:col-span-2" : "min-h-[14rem] md:col-span-2 lg:col-span-1"}">
      <div class="relative z-10">
        <h3 class="font-display uppercase leading-none ${large ? "text-6xl sm:text-7xl" : "text-4xl"} group-hover:underline">${category.name}</h3>
        <p class="mt-3 max-w-[16rem] text-sm opacity-70">${category.description ?? ""}</p>
      </div>
      <span aria-hidden="true" class="pointer-events-none absolute -rotate-12 ${large ? "-bottom-6 -right-10 w-[88%]" : wide ? "-bottom-6 -right-6 w-[46%]" : "-bottom-8 -right-12 w-[62%]"}"
        style="${style.shoe}">${raw(SHOE_SVG)}</span>
      <span class="relative z-10 mt-6 w-fit rounded-full px-4 py-2 text-sm font-medium shadow-sm ${style.button}">Shop ${category.name.toLowerCase()}</span>
    </a>`;
}

function renderCategories(categories) {
  const grid = document.getElementById("category-grid");
  if (categories.length === 0) {
    grid.innerHTML = errorBox("Could not load categories.");
    return;
  }
  // The layout is designed for four panels; extra categories are still reachable from the header.
  grid.innerHTML = html`${categories.slice(0, 4).map(categoryPanel)}`;
}

// ---------------------------------------------------------------------
// New arrivals
// ---------------------------------------------------------------------

async function loadNewArrivals() {
  const grid = document.getElementById("new-arrivals-grid");
  grid.innerHTML = productCardSkeleton(4);
  try {
    const page = await catalog.products({ sort: "newest", page_size: 4 });
    grid.innerHTML = html`${page.items.map(productCard)}`;
  } catch {
    grid.innerHTML = html`<div class="col-span-full">${errorBox("Could not load products. Is the server running?")}</div>`;
  }
}

// ---------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------

async function start() {
  initLayout();
  loadHeroFacts();
  loadNewArrivals();
  const categories = await catalog.categories().catch(() => []);
  renderHeroCategories(categories);
  renderCategories(categories);
}

start();
