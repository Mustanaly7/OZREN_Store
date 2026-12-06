// Cart page: change quantities, remove items, go to checkout.
//
// Every change calls the API, which returns the whole updated cart,
// and we simply redraw. The server is always the source of truth.

import { cart } from "../api.js";
import { initLayout, updateCartBadge } from "../layout.js";
import { errorBox, formatPrice, html, productImage, showToast } from "../ui.js";

const MAX_QTY = 10;
const container = document.getElementById("cart");
let user = null;
let busy = false; // ignore clicks while a request is running

function renderMessages(messages) {
  document.getElementById("cart-messages").innerHTML = html`${messages.map((m) => html`
    <p class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">${m}</p>`)}`;
}

function cartRow(item) {
  const maxQty = Math.min(item.stock, MAX_QTY);
  const url = `/product.html?slug=${encodeURIComponent(item.product_slug)}`;
  // productImage() expects a product-like object
  const image = productImage({ id: item.product_id, name: item.product_name, image_url: item.image_url });
  return html`
    <li class="flex gap-4 py-6">
      <a href="${url}" class="h-24 w-24 shrink-0 overflow-hidden rounded-xl sm:h-32 sm:w-32">${image}</a>
      <div class="flex flex-1 flex-col justify-between gap-3 sm:flex-row">
        <div>
          <a href="${url}" class="font-semibold hover:underline">${item.product_name}</a>
          <p class="mt-1 text-sm text-stone-500">${item.color} · Size ${item.size}</p>
          <p class="mt-1 text-sm text-stone-500">${formatPrice(item.unit_price)} each</p>
          ${item.stock <= 3 && html`<p class="mt-1 text-sm font-medium text-orange-700">Only ${item.stock} left</p>`}
        </div>
        <div class="flex items-center gap-6 sm:flex-col sm:items-end sm:justify-between">
          <p class="font-semibold">${formatPrice(item.line_total)}</p>
          <div class="flex items-center gap-3">
            <div class="flex items-center rounded-full border border-stone-300 bg-white">
              <button type="button" data-action="qty" data-id="${item.variant_id}" data-qty="${item.quantity - 1}"
                class="px-3 py-1.5 disabled:opacity-30" ${item.quantity <= 1 ? "disabled" : ""} aria-label="Decrease quantity">−</button>
              <span class="w-8 text-center text-sm font-medium" aria-label="Quantity">${item.quantity}</span>
              <button type="button" data-action="qty" data-id="${item.variant_id}" data-qty="${item.quantity + 1}"
                class="px-3 py-1.5 disabled:opacity-30" ${item.quantity >= maxQty ? "disabled" : ""} aria-label="Increase quantity">+</button>
            </div>
            <button type="button" data-action="remove" data-id="${item.variant_id}"
              class="text-sm text-stone-500 underline hover:text-red-700">Remove</button>
          </div>
        </div>
      </div>
    </li>`;
}

function render(data) {
  updateCartBadge(data.item_count);
  renderMessages(data.messages);

  if (data.items.length === 0) {
    container.innerHTML = html`
      <div class="rounded-3xl bg-white p-12 text-center ring-1 ring-stone-200">
        <p class="text-lg font-semibold">Your cart is empty.</p>
        <p class="mt-1 text-stone-500">Find a pair you love.</p>
        <a href="/shop.html" class="mt-6 inline-block rounded-full bg-stone-900 px-6 py-3 font-semibold text-white">Start shopping</a>
      </div>`;
    return;
  }

  // Guests must log in first; login.html sends them back to checkout afterwards
  // (and their cart is merged into their account).
  const checkoutUrl = user ? "/checkout.html" : `/login.html?next=${encodeURIComponent("/checkout.html")}`;

  container.innerHTML = html`
    <div class="grid gap-10 lg:grid-cols-[1fr_22rem]">
      <ul class="divide-y divide-stone-200 border-y border-stone-200">${data.items.map(cartRow)}</ul>

      <aside class="h-fit rounded-3xl bg-white p-6 ring-1 ring-stone-200">
        <h2 class="text-lg font-bold">Order summary</h2>
        <dl class="mt-4 space-y-3 text-sm">
          <div class="flex justify-between"><dt class="text-stone-500">Subtotal (${data.item_count} ${data.item_count === 1 ? "pair" : "pairs"})</dt><dd>${formatPrice(data.subtotal)}</dd></div>
          <div class="flex justify-between"><dt class="text-stone-500">Shipping</dt><dd class="text-emerald-700">Free</dd></div>
          <div class="flex justify-between border-t border-stone-200 pt-3 text-base font-bold"><dt>Total</dt><dd>${formatPrice(data.subtotal)}</dd></div>
        </dl>
        <a href="${checkoutUrl}" class="mt-6 block rounded-full bg-orange-600 py-4 text-center font-semibold text-white hover:bg-orange-500">
          ${user ? "Checkout" : "Log in to check out"}
        </a>
        <a href="/shop.html" class="mt-3 block text-center text-sm underline">Continue shopping</a>
      </aside>
    </div>`;
}

container.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button || button.disabled || busy) return;
  const variantId = Number(button.dataset.id);

  busy = true;
  try {
    const data =
      button.dataset.action === "remove"
        ? await cart.remove(variantId)
        : await cart.update(variantId, Number(button.dataset.qty));
    render(data);
  } catch (err) {
    showToast(err.message, "error");
    render(await cart.get()); // re-sync with the server
  } finally {
    busy = false;
  }
});

async function start() {
  user = await initLayout();
  try {
    render(await cart.get());
  } catch (err) {
    container.innerHTML = errorBox(err.message);
  }
}

start();
