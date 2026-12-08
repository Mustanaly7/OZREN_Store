// Home page: hero, category panels, newest products.
//
// The small facts in the hero (categories, colors, number of styles) come from
// the real catalog, so they stay true when an admin adds or hides products.

import { catalog } from "../api.js";
import { initLayout } from "../layout.js";
import { colorHex, errorBox, html, productCard, productCardSkeleton, productImage, raw, SHOE_SVG, SWATCH_OUTLINE } from "../ui.js";

// Category panels show a real product photo from that category. The photos are shot on a
// dark grey studio backdrop, so the panel uses the same grey and a gradient fades the
// photo's left edge into it: no visible seam, and the text on the left stays readable.
// Each panel keeps its own accent color on the "N styles" tag and the button.
const PHOTO_BACKDROP = "bg-[#333436]";
const PHOTO_FADE = "from-[#333436] via-[#333436]/50 via-35% to-transparent";
const PANEL_ACCENTS = [
  { tag: "text-volt", button: "bg-volt text-asphalt group-hover:bg-chalk" },
  { tag: "text-[#e7ddcc]", button: "bg-[#e7ddcc] text-asphalt group-hover:bg-volt" },
  { tag: "text-gum", button: "bg-chalk text-asphalt group-hover:bg-volt" },
  { tag: "text-volt", button: "bg-chalk text-asphalt group-hover:bg-volt" },
];

// Fallback for a category that has no photo yet: a flat color panel with the drawn shoe
// (CSS variables used by SHOE_SVG set its colors).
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
    <span title="${color}" class="h-10 w-10 rounded-full border-2 border-[#2b2d32] ${SWATCH_OUTLINE}" style="background:${colorHex(color)}"></span>`)}`;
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

// Grid placement for the four panels.
//   Phones (2 columns):   large and wide panels take a full row, the two small ones share a row.
//   Tablets (4 columns):  large panel on the left, the two small ones stacked on the right,
//                         the wide one across the full width underneath.
//   Large screens:        large panel on the left; on the right two small ones above the wide one.
function panelSize(index) {
  if (index === 0) return "col-span-2 aspect-[16/10] md:row-span-2 md:aspect-auto md:min-h-[26rem]";
  if (index === 3) return "col-span-2 aspect-[16/10] md:col-span-4 md:aspect-auto md:min-h-[14rem] lg:col-span-2";
  return "aspect-[4/5] md:col-span-2 md:aspect-auto md:min-h-[14rem] lg:col-span-1";
}

// Shared by both panel styles. On phones a panel shows only its name (and the style count);
// the description and the "Shop ..." button appear from tablet size up, where there's room.
const PANEL_LINK = "group relative flex flex-col justify-end overflow-hidden rounded-[1.5rem] p-4 sm:p-6 md:justify-between md:rounded-[2rem] md:p-8";
const PANEL_DESCRIPTION = "mt-3 hidden text-sm md:block";
const PANEL_BUTTON = "relative z-10 mt-6 hidden w-fit items-center gap-2 rounded-full px-4 py-2 text-sm font-medium shadow-sm transition-colors md:inline-flex";
// Phones get a small round arrow in the corner instead of the button.
const PANEL_ARROW = "absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full text-sm md:hidden";

function panelTitle(category, index) {
  const size = index === 0 ? "text-4xl md:text-6xl lg:text-7xl" : index === 3 ? "text-4xl" : "text-2xl sm:text-3xl md:text-4xl";
  return html`<h3 class="break-words font-display uppercase leading-none ${size}">${category.name}</h3>`;
}

function categoryPanel({ category, product, total }, index) {
  const href = `/shop.html?category=${encodeURIComponent(category.slug)}`;
  if (!product) return fallbackPanel(category, index, href);

  const small = index !== 0 && index !== 3;
  const accent = PANEL_ACCENTS[index % PANEL_ACCENTS.length];
  // Where the photo goes, so the shoe isn't hidden behind the text:
  // - small panels on phones: the photo fills the tile and fades out at the bottom, where the name sits;
  // - everywhere else: the photo fills the right part of the panel and fades out to the left.
  const photoBox = small
    ? "inset-0 md:left-auto md:w-[78%]"
    : `inset-y-0 right-0 w-[62%] ${index === 0 ? "md:w-[80%]" : "md:w-[58%]"}`;
  const fadeDirection = small ? "bg-linear-to-t md:bg-linear-to-r" : "bg-linear-to-r";
  return html`
    <a href="${href}" class="${PANEL_LINK} text-chalk ${PHOTO_BACKDROP} ${panelSize(index)}">
      <div aria-hidden="true" class="pointer-events-none absolute ${photoBox}">
        ${productImage(product, "transition-transform duration-700 ease-out group-hover:scale-105")}
        <div class="absolute inset-0 ${fadeDirection} ${PHOTO_FADE}"></div>
      </div>
      <span aria-hidden="true" class="${PANEL_ARROW} ${accent.button}">→</span>
      <div class="relative z-10">
        <p class="font-condensed text-xs uppercase tracking-[0.2em] ${accent.tag}">${total} ${total === 1 ? "style" : "styles"}</p>
        <div class="mt-1 md:mt-2">${panelTitle(category, index)}</div>
        <p class="${PANEL_DESCRIPTION} ${index === 0 ? "max-w-[16rem]" : "max-w-[11rem]"} text-chalk/75">${category.description ?? ""}</p>
      </div>
      <span class="${PANEL_BUTTON} ${accent.button}">
        Shop ${category.name.toLowerCase()}
        <span aria-hidden="true" class="transition-transform group-hover:translate-x-1">→</span>
      </span>
    </a>`;
}

function fallbackPanel(category, index, href) {
  const style = PANEL_STYLES[index % PANEL_STYLES.length];
  const large = index === 0;
  const wide = index === 3;
  return html`
    <a href="${href}" class="${PANEL_LINK} ${style.panel} ${panelSize(index)}">
      <span aria-hidden="true" class="pointer-events-none absolute -rotate-12 ${large ? "-bottom-6 -right-10 w-[70%] md:w-[88%]" : wide ? "-bottom-6 -right-6 w-[46%]" : "-right-8 top-6 w-[90%] md:-bottom-8 md:-right-12 md:top-auto md:w-[62%]"}"
        style="${style.shoe}">${raw(SHOE_SVG)}</span>
      <span aria-hidden="true" class="${PANEL_ARROW} ${style.button}">→</span>
      <div class="relative z-10">
        ${panelTitle(category, index)}
        <p class="${PANEL_DESCRIPTION} max-w-[16rem] opacity-70">${category.description ?? ""}</p>
      </div>
      <span class="${PANEL_BUTTON} ${style.button}">Shop ${category.name.toLowerCase()}</span>
    </a>`;
}

// For each category, fetch its newest product (for the photo) and the style count.
// The four requests run at the same time; one failing just gives that panel the fallback.
async function loadCategoryPhotos(categories) {
  return Promise.all(categories.map(async (category) => {
    try {
      const page = await catalog.products({ category: category.slug, sort: "newest", page_size: 1 });
      const product = page.items.find((p) => p.image_url) ?? null;
      return { category, product, total: page.total };
    } catch {
      return { category, product: null, total: 0 };
    }
  }));
}

async function renderCategories(categories) {
  const grid = document.getElementById("category-grid");
  if (categories.length === 0) {
    grid.innerHTML = errorBox("Could not load categories.");
    return;
  }
  // The layout is designed for four panels; extra categories are still reachable from the header.
  const shown = categories.slice(0, 4);
  // Placeholder blocks with the same shapes, so the page doesn't jump while photos load.
  grid.innerHTML = html`${shown.map((_, i) => html`<div class="animate-pulse rounded-[2rem] ${PHOTO_BACKDROP} ${panelSize(i)}"></div>`)}`;
  const panels = await loadCategoryPhotos(shown);
  grid.innerHTML = html`${panels.map(categoryPanel)}`;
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
