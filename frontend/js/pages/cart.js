// Cart page: change quantities, remove items, go to checkout.
//
// The cart itself lives in the Redux store (store.js): in this browser for
// guests, on the server for logged-in users. Every change returns the full cart
// (names, prices, stock, fresh from the API) and we simply redraw.

import { initLayout } from "../layout.js";
import { changeQuantity, loadCart, MAX_QTY, removeFromCart } from "../store.js";
import { errorBox, formatPrice, html, productImage, showToast } from "../ui.js";
const container = document.getElementById("cart");
let user = null;
let busy = false; // ignore clicks while a request is running

function renderMessages(messages) {
  document.getElementById("cart-messages").innerHTML = html`${messages.map((m) => html`
    <p class="rounded-xl border border-volt/30 bg-volt/10 p-3 text-sm text-volt">${m}</p>`)}`;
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
          <p class="mt-1 text-sm text-chalk/60">${item.color} · Size ${item.size}</p>
          <p class="mt-1 text-sm text-chalk/60">${formatPrice(item.unit_price)} each</p>
          ${item.stock <= 3 && html`<p class="mt-1 text-sm font-medium text-volt">Only ${item.stock} left</p>`}
        </div>
        <div class="flex items-center gap-6 sm:flex-col sm:items-end sm:justify-between">
          <p class="font-semibold">${formatPrice(item.line_total)}</p>
          <div class="flex items-center gap-3">
            <div class="flex items-center rounded-full border border-chalk/20 bg-graphite">
              <button type="button" data-action="qty" data-id="${item.variant_id}" data-qty="${item.quantity - 1}"
                class="px-3 py-1.5 disabled:opacity-30" ${item.quantity <= 1 ? "disabled" : ""} aria-label="Decrease quantity">−</button>
              <span class="w-8 text-center text-sm font-medium" aria-label="Quantity">${item.quantity}</span>
              <button type="button" data-action="qty" data-id="${item.variant_id}" data-qty="${item.quantity + 1}"
                class="px-3 py-1.5 disabled:opacity-30" ${item.quantity >= maxQty ? "disabled" : ""} aria-label="Increase quantity">+</button>
            </div>
            <button type="button" data-action="remove" data-id="${item.variant_id}"
              class="text-sm text-chalk/60 underline hover:text-red-400">Remove</button>
          </div>
        </div>
      </div>
    </li>`;
}

function render(data) {
  renderMessages(data.messages);

  if (data.items.length === 0) {
    container.innerHTML = html`
      <div class="rounded-3xl bg-graphite p-12 text-center ring-1 ring-chalk/10">
        <p class="text-lg font-semibold">Your cart is empty.</p>
        <p class="mt-1 text-chalk/60">Find a pair you love.</p>
        <a href="/shop.html" class="mt-6 inline-block rounded-full bg-chalk px-6 py-3 font-semibold text-asphalt">Start shopping</a>
      </div>`;
    return;
  }

  // Guests must log in first; login.html sends them back to checkout afterwards
  // (and their cart is merged into their account).
  const checkoutUrl = user ? "/checkout.html" : `/login.html?next=${encodeURIComponent("/checkout.html")}`;

  container.innerHTML = html`
    <div class="grid gap-10 lg:grid-cols-[1fr_22rem]">
      <ul class="divide-y divide-chalk/10 border-y border-chalk/10">${data.items.map(cartRow)}</ul>

      <aside class="h-fit rounded-3xl bg-graphite p-6 ring-1 ring-chalk/10">
        <h2 class="font-condensed text-xl font-medium uppercase tracking-wide">Order summary</h2>
        <dl class="mt-4 space-y-3 text-sm">
          <div class="flex justify-between"><dt class="text-chalk/60">Subtotal (${data.item_count} ${data.item_count === 1 ? "pair" : "pairs"})</dt><dd>${formatPrice(data.subtotal)}</dd></div>
          <div class="flex justify-between"><dt class="text-chalk/60">Shipping</dt><dd class="text-emerald-400">Free</dd></div>
          <div class="flex justify-between border-t border-chalk/10 pt-3 text-base font-bold"><dt>Total</dt><dd>${formatPrice(data.subtotal)}</dd></div>
        </dl>
        <a href="${checkoutUrl}" class="mt-6 block rounded-full bg-volt py-4 text-center font-semibold text-asphalt hover:bg-chalk">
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
        ? await removeFromCart(variantId)
        : await changeQuantity(variantId, Number(button.dataset.qty));
    render(data);
  } catch (err) {
    showToast(err.message, "error");
    try {
      render(await loadCart()); // re-sync with the server
    } catch {
      // still unreachable: keep showing what we had
    }
  } finally {
    busy = false;
  }
});

async function start() {
  user = await initLayout();
  try {
    render(await loadCart());
  } catch (err) {
    container.innerHTML = errorBox(err.message);
  }
}

start();
