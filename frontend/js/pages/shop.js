// Shop page: product grid with filters, sorting and pagination.
//
// The filters live in the URL (?category=running&size=42&page=2). That way
// the back button works, and you can bookmark or share a filtered view.

import { catalog } from "../api.js";
import { highlightCategory, initLayout } from "../layout.js";
import { colorHex, errorBox, formatPrice, html, productCard, productCardSkeleton } from "../ui.js";

const FILTER_KEYS = ["category", "q", "size", "color", "min_price", "max_price", "sort", "page"];
const PAGE_SIZE = 12;

let state = readStateFromUrl();
let categories = [];
let filterOptions = { colors: [], sizes: [], min_price: null, max_price: null };
let latestRequest = 0; // used to ignore slow, outdated responses

// ---------------------------------------------------------------------
// State <-> URL
// ---------------------------------------------------------------------

function readStateFromUrl() {
  const params = new URLSearchParams(location.search);
  const result = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    if (value) result[key] = value;
  }
  return result;
}

/** Change some filters, update the URL, and reload the products. */
function updateState(changes) {
  const next = { ...state, ...changes };
  // Changing any filter takes you back to page 1.
  if (!("page" in changes)) delete next.page;
  for (const key of FILTER_KEYS) {
    if (next[key] === undefined || next[key] === null || next[key] === "") delete next[key];
  }
  state = next;
  const qs = new URLSearchParams(state).toString();
  history.pushState(null, "", qs ? `?${qs}` : location.pathname);
  render();
}

window.addEventListener("popstate", () => {
  state = readStateFromUrl();
  render();
});

// ---------------------------------------------------------------------
// Filters sidebar
// ---------------------------------------------------------------------

function filterSection(title, content) {
  return html`<div>
    <h2 class="mb-3 text-sm font-semibold uppercase tracking-wider text-stone-500">${title}</h2>
    ${content}
  </div>`;
}

function renderFilters() {
  const categoryList = html`<ul class="space-y-1">
    ${[{ slug: "", name: "All shoes" }, ...categories].map((c) => {
      const active = (state.category ?? "") === c.slug;
      return html`<li><button type="button" data-category="${c.slug}"
        class="w-full rounded-lg px-3 py-2 text-left text-sm ${active ? "bg-stone-900 text-white" : "hover:bg-stone-200"}">${c.name}</button></li>`;
    })}
  </ul>`;

  const sizeGrid = html`<div class="grid grid-cols-4 gap-2">
    ${filterOptions.sizes.map((size) => {
      const active = state.size === size;
      return html`<button type="button" data-size="${size}" aria-pressed="${active}"
        class="rounded-lg border py-2 text-sm ${active ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white hover:border-stone-900"}">${size}</button>`;
    })}
  </div>`;

  const colorList = html`<div class="flex flex-wrap gap-2">
    ${filterOptions.colors.map((color) => {
      const active = (state.color ?? "").toLowerCase() === color.toLowerCase();
      return html`<button type="button" data-color="${color}" aria-pressed="${active}" title="${color}"
        class="flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm ${active ? "border-stone-900 ring-1 ring-stone-900" : "border-stone-300 bg-white hover:border-stone-900"}">
        <span class="h-6 w-6 rounded-full border border-stone-300" style="background:${colorHex(color)}"></span>${color}
      </button>`;
    })}
  </div>`;

  const priceForm = html`<form id="price-form" class="flex items-center gap-2">
    <input name="min_price" type="number" min="0" step="1" inputmode="numeric" aria-label="Minimum price"
      placeholder="${filterOptions.min_price ? `$${Math.floor(Number(filterOptions.min_price))}` : "Min"}"
      value="${state.min_price ?? ""}" class="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
    <span class="text-stone-400">–</span>
    <input name="max_price" type="number" min="0" step="1" inputmode="numeric" aria-label="Maximum price"
      placeholder="${filterOptions.max_price ? `$${Math.ceil(Number(filterOptions.max_price))}` : "Max"}"
      value="${state.max_price ?? ""}" class="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
    <button class="rounded-lg bg-stone-900 px-3 py-2 text-sm font-medium text-white">Go</button>
  </form>`;

  document.getElementById("filters").innerHTML = html`
    ${filterSection("Category", categoryList)}
    ${filterOptions.sizes.length > 0 && filterSection("Size (EU)", sizeGrid)}
    ${filterOptions.colors.length > 0 && filterSection("Color", colorList)}
    ${filterSection("Price", priceForm)}`;
}

// One click listener for the whole sidebar ("event delegation"), instead of
// one listener per button. It keeps working after the sidebar is re-drawn.
document.getElementById("filters").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-category], button[data-size], button[data-color]");
  if (!button) return;
  const { category, size, color } = button.dataset;
  if (category !== undefined) updateState({ category });
  // Clicking the active size or color again turns it off.
  if (size !== undefined) updateState({ size: state.size === size ? "" : size });
  if (color !== undefined) {
    updateState({ color: (state.color ?? "").toLowerCase() === color.toLowerCase() ? "" : color });
  }
});

document.getElementById("filters").addEventListener("submit", (event) => {
  if (event.target.id !== "price-form") return;
  event.preventDefault();
  const form = new FormData(event.target);
  updateState({ min_price: form.get("min_price"), max_price: form.get("max_price") });
});

document.getElementById("sort").addEventListener("change", (event) => {
  updateState({ sort: event.target.value === "newest" ? "" : event.target.value });
});

document.getElementById("toggle-filters").addEventListener("click", (event) => {
  const panel = document.getElementById("filters");
  const isHidden = panel.classList.toggle("hidden");
  event.currentTarget.setAttribute("aria-expanded", String(!isHidden));
});

// ---------------------------------------------------------------------
// Active filter "chips" (click x to remove)
// ---------------------------------------------------------------------

function renderActiveFilters() {
  const chips = [];
  if (state.q) chips.push({ key: "q", label: `"${state.q}"` });
  if (state.size) chips.push({ key: "size", label: `Size ${state.size}` });
  if (state.color) chips.push({ key: "color", label: state.color });
  if (state.min_price || state.max_price) {
    const label = `${state.min_price ? formatPrice(state.min_price) : "$0"} – ${state.max_price ? formatPrice(state.max_price) : "any"}`;
    chips.push({ key: "price", label });
  }

  const container = document.getElementById("active-filters");
  container.innerHTML = html`
    ${chips.map((chip) => html`
      <button type="button" data-remove="${chip.key}"
        class="flex items-center gap-2 rounded-full bg-stone-200 px-3 py-1 text-sm hover:bg-stone-300">
        ${chip.label}<span aria-hidden="true">×</span><span class="sr-only">Remove filter</span>
      </button>`)}
    ${chips.length > 1 && html`<button type="button" data-remove="all" class="text-sm underline">Clear all</button>`}`;
}

document.getElementById("active-filters").addEventListener("click", (event) => {
  const key = event.target.closest("button[data-remove]")?.dataset.remove;
  if (!key) return;
  if (key === "all") updateState({ q: "", size: "", color: "", min_price: "", max_price: "" });
  else if (key === "price") updateState({ min_price: "", max_price: "" });
  else updateState({ [key]: "" });
});

// ---------------------------------------------------------------------
// Products + pagination
// ---------------------------------------------------------------------

function renderPagination(page) {
  const nav = document.getElementById("pagination");
  if (page.pages <= 1) {
    nav.innerHTML = "";
    return;
  }
  const button = (label, targetPage, disabled) => html`
    <button type="button" data-page="${targetPage}" ${disabled ? "disabled" : ""}
      class="rounded-full border border-stone-300 px-4 py-2 text-sm font-medium hover:bg-stone-100 disabled:opacity-40 disabled:hover:bg-transparent">${label}</button>`;
  nav.innerHTML = html`
    ${button("← Previous", page.page - 1, page.page <= 1)}
    <span class="text-sm text-stone-500">Page ${page.page} of ${page.pages}</span>
    ${button("Next →", page.page + 1, page.page >= page.pages)}`;
}

document.getElementById("pagination").addEventListener("click", (event) => {
  const target = event.target.closest("button[data-page]");
  if (!target || target.disabled) return;
  updateState({ page: target.dataset.page });
  window.scrollTo({ top: 0, behavior: "smooth" });
});

async function loadProducts() {
  const grid = document.getElementById("product-grid");
  const count = document.getElementById("result-count");
  grid.innerHTML = productCardSkeleton(6);

  const requestId = ++latestRequest;
  try {
    const page = await catalog.products({ ...state, page_size: PAGE_SIZE });
    if (requestId !== latestRequest) return; // a newer request has started; ignore this one

    count.textContent = `${page.total} ${page.total === 1 ? "shoe" : "shoes"}`;
    if (page.items.length === 0) {
      grid.innerHTML = html`<div class="col-span-full rounded-2xl bg-white p-10 text-center ring-1 ring-stone-200">
        <p class="font-semibold">No shoes match these filters.</p>
        <p class="mt-1 text-sm text-stone-500">Try removing a filter or searching for something else.</p>
      </div>`;
    } else {
      grid.innerHTML = html`${page.items.map(productCard)}`;
    }
    renderPagination(page);
  } catch (err) {
    if (requestId !== latestRequest) return;
    count.textContent = "";
    grid.innerHTML = html`<div class="col-span-full">${errorBox(err.message)}</div>`;
    document.getElementById("pagination").innerHTML = "";
  }
}

// ---------------------------------------------------------------------
// Draw everything for the current state
// ---------------------------------------------------------------------

function render() {
  const category = categories.find((c) => c.slug === state.category);
  const title = state.q ? `Results for "${state.q}"` : category ? category.name : "All shoes";
  document.getElementById("page-title").textContent = title;
  document.title = `${title} · OZREN`;
  document.getElementById("sort").value = state.sort ?? "newest";
  highlightCategory(state.category ?? "");

  renderFilters();
  renderActiveFilters();
  loadProducts();
}

async function start() {
  // Load the layout, categories and filter options in parallel, then draw.
  const [, loadedCategories, loadedFilters] = await Promise.all([
    initLayout(),
    catalog.categories().catch(() => []),
    catalog.filters().catch(() => filterOptions),
  ]);
  categories = loadedCategories;
  filterOptions = loadedFilters;
  render();
}

start();
