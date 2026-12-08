// Product page: pick a color and size, see stock, choose quantity.
// URL: /product.html?slug=ozren-aero

import { ApiError, catalog } from "../api.js";
import { initLayout } from "../layout.js";
import { addToCart as addToCartStore, MAX_QTY } from "../store.js";
import { colorHex, errorBox, formatPrice, html, productCard, productImage, showToast, SWATCH_OUTLINE } from "../ui.js";

const container = document.getElementById("product");
let product = null;
let selectedColor = null;
let selectedSize = null;
let quantity = 1;

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------

function sizeSortKey(size) {
  const n = parseFloat(size);
  return Number.isNaN(n) ? Infinity : n;
}

function variantsForColor(color) {
  return product.variants
    .filter((v) => v.color === color)
    .sort((a, b) => sizeSortKey(a.size) - sizeSortKey(b.size));
}

function selectedVariant() {
  return product.variants.find((v) => v.color === selectedColor && v.size === selectedSize) ?? null;
}

function stockMessage(variant) {
  if (!variant) return html`<span class="text-chalk/60">Select a size to see availability.</span>`;
  if (variant.stock === 0) return html`<span class="font-medium text-red-400">Sold out in this size.</span>`;
  if (variant.stock <= 3) return html`<span class="font-medium text-volt">Only ${variant.stock} left!</span>`;
  return html`<span class="font-medium text-emerald-400">In stock</span>`;
}

// ---------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------

function render() {
  const colors = [...new Set(product.variants.map((v) => v.color))].sort();
  const sizes = variantsForColor(selectedColor);
  const variant = selectedVariant();
  const maxQty = variant ? Math.min(variant.stock, MAX_QTY) : 1;
  const canAdd = variant && variant.stock > 0;

  container.innerHTML = html`
    <nav class="mb-6 text-sm text-chalk/60" aria-label="Breadcrumb">
      <a href="/shop.html" class="hover:underline">Shop</a>
      <span class="mx-1">/</span>
      <a href="/shop.html?category=${encodeURIComponent(product.category.slug)}" class="hover:underline">${product.category.name}</a>
      <span class="mx-1">/</span>
      <span class="text-chalk">${product.name}</span>
    </nav>

    <div class="grid gap-10 md:grid-cols-2">
      <div class="aspect-square overflow-hidden rounded-3xl">${productImage(product)}</div>

      <div>
        <p class="text-sm uppercase tracking-wider text-chalk/60">${product.category.name}</p>
        <h1 class="mt-2 font-display text-5xl uppercase leading-none tracking-wide sm:text-6xl">${product.name}</h1>
        <p class="mt-3 text-2xl font-semibold">${formatPrice(product.price)}</p>
        ${product.description && html`<p class="mt-6 leading-relaxed text-chalk/70">${product.description}</p>`}

        <!-- Color -->
        <fieldset class="mt-8">
          <legend class="text-sm font-semibold">Color: <span class="font-normal text-chalk/70">${selectedColor}</span></legend>
          <div class="mt-3 flex flex-wrap gap-3">
            ${colors.map((color) => html`
              <button type="button" data-color="${color}" aria-pressed="${color === selectedColor}" title="${color}"
                class="h-10 w-10 rounded-full border-2 ${SWATCH_OUTLINE} ${color === selectedColor ? "border-volt ring-2 ring-volt ring-offset-2 ring-offset-asphalt" : "border-chalk/20 hover:border-chalk/60"}"
                style="background:${colorHex(color)}"><span class="sr-only">${color}</span></button>`)}
          </div>
        </fieldset>

        <!-- Size -->
        <fieldset id="size-picker" class="mt-8 scroll-mt-28 rounded-xl transition-shadow">
          <legend class="text-sm font-semibold">Size (EU)</legend>
          <div class="mt-3 grid grid-cols-5 gap-2 sm:grid-cols-6">
            ${sizes.map((v) => {
              const active = v.size === selectedSize;
              const soldOut = v.stock === 0;
              return html`<button type="button" data-size="${v.size}" ${soldOut ? "disabled" : ""} aria-pressed="${active}"
                class="rounded-lg border py-3 text-sm font-medium ${active
                  ? "border-volt bg-volt text-asphalt"
                  : soldOut
                    ? "cursor-not-allowed border-chalk/10 text-chalk/30 line-through"
                    : "border-chalk/20 bg-graphite hover:border-chalk"}"
                title="${soldOut ? "Sold out" : `Size ${v.size}`}">${v.size}</button>`;
            })}
          </div>
          <p class="mt-3 text-sm" id="stock-message">${stockMessage(variant)}</p>
        </fieldset>

        <!-- Quantity + add to cart. On phones this bar sticks to the bottom of the screen
             while you scroll through the details, so "Add to cart" is always in reach. -->
        <div class="sticky bottom-0 z-20 -mx-4 mt-8 flex items-center gap-3 border-t border-chalk/10 bg-asphalt/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 md:static md:mx-0 md:gap-4 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
          <div class="flex shrink-0 items-center rounded-full border border-chalk/20 bg-graphite">
            <button type="button" data-qty="-1" class="px-3 py-3 text-lg disabled:opacity-30 sm:px-4" ${quantity <= 1 ? "disabled" : ""} aria-label="Decrease quantity">−</button>
            <input id="qty" type="number" min="1" max="${maxQty}" value="${quantity}" aria-label="Quantity"
              class="no-spinner w-10 bg-transparent text-center font-medium outline-none sm:w-12">
            <button type="button" data-qty="1" class="px-3 py-3 text-lg disabled:opacity-30 sm:px-4" ${quantity >= maxQty ? "disabled" : ""} aria-label="Increase quantity">+</button>
          </div>
          <!-- With no size picked yet the button stays clickable: it scrolls to the sizes. -->
          <button id="add-to-cart" type="button" ${variant && !canAdd ? "disabled" : ""}
            class="flex-1 whitespace-nowrap rounded-full px-4 py-4 font-semibold sm:px-8 disabled:cursor-not-allowed disabled:bg-chalk/20 disabled:text-chalk/50 ${variant ? "bg-volt text-asphalt hover:bg-chalk" : "bg-chalk/15 text-chalk hover:bg-chalk/25"}">
            ${variant ? (canAdd ? "Add to cart" : "Sold out") : "Select a size"}
          </button>
        </div>

        <ul class="mt-8 space-y-2 border-t border-chalk/10 pt-6 text-sm text-chalk/70">
          <li>✓ Free shipping on every order</li>
          <li>✓ Free 30-day returns</li>
          ${variant && html`<li class="text-chalk/40">SKU: ${variant.sku}</li>`}
        </ul>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------
// Interaction (one listener for the whole product area)
// ---------------------------------------------------------------------

container.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || button.disabled || !product) return;

  if (button.dataset.color) {
    selectedColor = button.dataset.color;
    // Keep the chosen size if it's also available in the new color.
    const sameSize = variantsForColor(selectedColor).find((v) => v.size === selectedSize && v.stock > 0);
    if (!sameSize) selectedSize = null;
    quantity = 1;
    render();
  } else if (button.dataset.size) {
    selectedSize = button.dataset.size;
    quantity = Math.min(quantity, Math.max(selectedVariant()?.stock ?? 1, 1), MAX_QTY);
    render();
  } else if (button.dataset.qty) {
    const variant = selectedVariant();
    const maxQty = variant ? Math.min(variant.stock, MAX_QTY) : 1;
    quantity = Math.min(Math.max(quantity + Number(button.dataset.qty), 1), maxQty);
    render();
  } else if (button.id === "add-to-cart") {
    if (selectedVariant()) addToCart();
    else showSizePicker();
  }
});

container.addEventListener("change", (event) => {
  if (event.target.id !== "qty") return;
  const variant = selectedVariant();
  const maxQty = variant ? Math.min(variant.stock, MAX_QTY) : 1;
  const typed = parseInt(event.target.value, 10);
  quantity = Number.isNaN(typed) ? 1 : Math.min(Math.max(typed, 1), maxQty);
  render();
});

/** "Select a size" was tapped: scroll to the sizes and flash a yellow outline around them. */
function showSizePicker() {
  const picker = document.getElementById("size-picker");
  picker.scrollIntoView({ behavior: "smooth", block: "start" });
  picker.classList.add("ring-2", "ring-volt", "ring-offset-8", "ring-offset-asphalt");
  setTimeout(() => picker.classList.remove("ring-2", "ring-volt", "ring-offset-8", "ring-offset-asphalt"), 1200);
  picker.querySelector("button[data-size]:not([disabled])")?.focus({ preventScroll: true });
}

async function addToCart() {
  const variant = selectedVariant();
  if (!variant) return;
  const button = document.getElementById("add-to-cart");
  button.disabled = true;
  button.textContent = "Adding…";
  try {
    // The Redux store saves it (browser for guests, server when logged in);
    // the header badge updates by itself.
    await addToCartStore(variant, quantity);
    showToast(`Added ${product.name} (size ${variant.size}) to your cart`, "success");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    render(); // redraw the button in its normal state
  }
}

// ---------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------

async function loadRelated() {
  try {
    const page = await catalog.products({ category: product.category.slug, page_size: 5 });
    const others = page.items.filter((p) => p.id !== product.id).slice(0, 4);
    if (others.length === 0) return;
    document.getElementById("related").innerHTML = html`${others.map(productCard)}`;
    document.getElementById("related-section").classList.remove("hidden");
  } catch {
    // "You may also like" is optional; if it fails, just don't show it.
  }
}

function showNotFound() {
  document.title = "Shoe not found · OZREN";
  container.innerHTML = html`
    <div class="mx-auto max-w-md py-20 text-center">
      <h1 class="font-display text-4xl uppercase tracking-wide">We couldn't find that shoe.</h1>
      <p class="mt-2 text-chalk/60">It may have been removed or the link is wrong.</p>
      <a href="/shop.html" class="mt-6 inline-block rounded-full bg-chalk px-6 py-3 font-semibold text-asphalt">Back to the shop</a>
    </div>`;
}

async function start() {
  initLayout();
  const slug = new URLSearchParams(location.search).get("slug");
  if (!slug) return showNotFound();

  try {
    product = await catalog.product(slug);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return showNotFound();
    container.innerHTML = errorBox(err.message);
    return;
  }

  document.title = `${product.name} · OZREN`;
  // Search engines that run JavaScript (like Google) pick up this product's own description.
  if (product.description) document.querySelector('meta[name="description"]')?.setAttribute("content", product.description);
  // Start with the first color that has something in stock.
  const firstInStock = product.variants.find((v) => v.stock > 0);
  selectedColor = (firstInStock ?? product.variants[0])?.color ?? null;
  render();
  loadRelated();
}

start();
