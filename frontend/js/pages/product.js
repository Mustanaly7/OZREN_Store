// Product page: pick a color and size, see stock, choose quantity.
// URL: /product.html?slug=ozren-aero

import { ApiError, cart, catalog } from "../api.js";
import { initLayout, updateCartBadge } from "../layout.js";
import { colorHex, errorBox, formatPrice, html, productCard, productImage, showToast } from "../ui.js";

const MAX_QTY = 10; // most pairs of one variant a customer can add at once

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
                class="h-10 w-10 rounded-full border-2 ${color === selectedColor ? "border-volt ring-2 ring-volt ring-offset-2 ring-offset-asphalt" : "border-chalk/20 hover:border-chalk/60"}"
                style="background:${colorHex(color)}"><span class="sr-only">${color}</span></button>`)}
          </div>
        </fieldset>

        <!-- Size -->
        <fieldset class="mt-8">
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

        <!-- Quantity + add to cart -->
        <div class="mt-8 flex flex-wrap items-center gap-4">
          <div class="flex items-center rounded-full border border-chalk/20 bg-graphite">
            <button type="button" data-qty="-1" class="px-4 py-3 text-lg disabled:opacity-30" ${quantity <= 1 ? "disabled" : ""} aria-label="Decrease quantity">−</button>
            <input id="qty" type="number" min="1" max="${maxQty}" value="${quantity}" aria-label="Quantity"
              class="no-spinner w-12 bg-transparent text-center font-medium outline-none">
            <button type="button" data-qty="1" class="px-4 py-3 text-lg disabled:opacity-30" ${quantity >= maxQty ? "disabled" : ""} aria-label="Increase quantity">+</button>
          </div>
          <button id="add-to-cart" type="button" ${canAdd ? "" : "disabled"}
            class="flex-1 rounded-full bg-volt px-8 py-4 font-semibold text-asphalt hover:bg-chalk disabled:cursor-not-allowed disabled:bg-chalk/20 disabled:text-chalk/50">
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
    addToCart();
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

async function addToCart() {
  const variant = selectedVariant();
  if (!variant) return;
  const button = document.getElementById("add-to-cart");
  button.disabled = true;
  button.textContent = "Adding…";
  try {
    const updated = await cart.add(variant.id, quantity);
    updateCartBadge(updated.item_count);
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
  // Start with the first color that has something in stock.
  const firstInStock = product.variants.find((v) => v.stock > 0);
  selectedColor = (firstInStock ?? product.variants[0])?.color ?? null;
  render();
  loadRelated();
}

start();
