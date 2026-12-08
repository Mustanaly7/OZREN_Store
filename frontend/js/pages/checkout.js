// Checkout: shipping form + order summary -> "Place order".
//
// Guests are sent to login.html?next=/checkout.html; after logging in their
// guest cart is merged into their account and they land back here.

import { orders } from "../api.js";
import { initLayout } from "../layout.js";
import { cartPlacedAsOrder, loadCart } from "../store.js";
import { errorBox, formatPrice, html, productImage } from "../ui.js";

const container = document.getElementById("checkout");
let currentCart = null;

function field(name, label, { value = "", autocomplete = "", required = true, type = "text", maxlength = 100, wide = false } = {}) {
  return html`
    <div class="${wide ? "sm:col-span-2" : ""}">
      <label for="${name}" class="text-sm font-medium">${label}${!required && html` <span class="font-normal text-chalk/40">(optional)</span>`}</label>
      <input id="${name}" name="${name}" type="${type}" value="${value}" autocomplete="${autocomplete}" maxlength="${maxlength}"
        ${required ? "required" : ""}
        class="mt-1 w-full rounded-xl border border-chalk/20 bg-graphite px-4 py-3 outline-none focus:border-volt">
    </div>`;
}

function summaryItem(item) {
  const image = productImage({ id: item.product_id, name: item.product_name, image_url: item.image_url });
  return html`
    <li class="flex gap-3 py-3">
      <div class="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg">${image}</div>
      <div class="flex-1 text-sm">
        <p class="font-medium">${item.product_name}</p>
        <p class="text-chalk/60">${item.color} · Size ${item.size} · ×${item.quantity}</p>
      </div>
      <p class="text-sm font-medium">${formatPrice(item.line_total)}</p>
    </li>`;
}

function render(user) {
  const c = currentCart;
  container.innerHTML = html`
    ${c.messages.length > 0 && html`<div class="mb-6 space-y-2">${c.messages.map((m) => html`
      <p class="rounded-xl border border-volt/30 bg-volt/10 p-3 text-sm text-volt">${m}</p>`)}</div>`}

    <form id="checkout-form" class="grid gap-10 lg:grid-cols-[1fr_24rem]" novalidate>
      <section class="rounded-3xl bg-graphite p-6 ring-1 ring-chalk/10 sm:p-8">
        <h2 class="font-condensed text-xl font-medium uppercase tracking-wide">Shipping address</h2>
        <div class="mt-6 grid gap-5 sm:grid-cols-2">
          ${field("shipping_name", "Full name", { value: user.full_name, autocomplete: "name", maxlength: 120, wide: true })}
          ${field("shipping_address", "Street address", { autocomplete: "street-address", maxlength: 255, wide: true })}
          ${field("shipping_city", "City", { autocomplete: "address-level2" })}
          ${field("shipping_postal_code", "Postal code", { autocomplete: "postal-code", maxlength: 20 })}
          ${field("shipping_country", "Country", { autocomplete: "country-name" })}
          ${field("shipping_phone", "Phone", { autocomplete: "tel", type: "tel", required: false, maxlength: 30 })}
        </div>
      </section>

      <aside class="h-fit rounded-3xl bg-graphite p-6 ring-1 ring-chalk/10">
        <h2 class="font-condensed text-xl font-medium uppercase tracking-wide">Your order</h2>
        <ul class="mt-2 divide-y divide-chalk/10">${c.items.map(summaryItem)}</ul>
        <dl class="mt-4 space-y-2 border-t border-chalk/10 pt-4 text-sm">
          <div class="flex justify-between"><dt class="text-chalk/60">Subtotal</dt><dd>${formatPrice(c.subtotal)}</dd></div>
          <div class="flex justify-between"><dt class="text-chalk/60">Shipping</dt><dd class="text-emerald-400">Free</dd></div>
          <div class="flex justify-between pt-2 text-base font-bold"><dt>Total</dt><dd>${formatPrice(c.subtotal)}</dd></div>
        </dl>
        <p id="form-error" class="mt-4 hidden whitespace-pre-line rounded-xl bg-red-500/15 p-3 text-sm text-red-300" role="alert"></p>
        <button type="submit" class="mt-6 w-full rounded-full bg-volt py-4 font-semibold text-asphalt hover:bg-chalk disabled:opacity-60">
          Place order
        </button>
        <p class="mt-3 text-center text-xs text-chalk/60">You'll pay on the next step (test mode, no real money).</p>
        <a href="/cart.html" class="mt-2 block text-center text-sm underline">Edit cart</a>
      </aside>
    </form>`;

  document.getElementById("checkout-form").addEventListener("submit", (e) => placeOrder(e, user));
}

function renderEmpty() {
  container.innerHTML = html`
    <div class="rounded-3xl bg-graphite p-12 text-center ring-1 ring-chalk/10">
      <p class="text-lg font-semibold">Your cart is empty.</p>
      <a href="/shop.html" class="mt-6 inline-block rounded-full bg-chalk px-6 py-3 font-semibold text-asphalt">Go to the shop</a>
    </div>`;
}

async function placeOrder(event, user) {
  event.preventDefault();
  const form = event.target;
  const errorEl = document.getElementById("form-error");
  errorEl.classList.add("hidden");

  // Quick browser-side check; the server validates again.
  const data = Object.fromEntries(new FormData(form));
  const missing = [...form.querySelectorAll("input[required]")].filter((i) => !i.value.trim());
  if (missing.length) {
    errorEl.textContent = "Please fill in: " + missing.map((i) => form.querySelector(`label[for=${i.id}]`).textContent.trim()).join(", ");
    errorEl.classList.remove("hidden");
    missing[0].focus();
    return;
  }

  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Placing order…";
  try {
    // expected_total: if prices changed since this page loaded, the server refuses.
    const order = await orders.place({ ...data, shipping_phone: data.shipping_phone || null, expected_total: currentCart.subtotal });
    cartPlacedAsOrder(); // the server emptied the saved cart; empty the Redux one too
    location.href = `/order.html?id=${order.id}`;
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.remove("hidden");
    button.disabled = false;
    button.textContent = "Place order";
    // Stock or prices changed: reload the summary so the customer sees the new numbers.
    if (err.status === 409) {
      const kept = Object.fromEntries(new FormData(form));
      currentCart = await loadCart();
      if (currentCart.items.length === 0) return renderEmpty();
      render(user);
      // Put back what the customer already typed into the re-drawn form.
      for (const [name, value] of Object.entries(kept)) document.getElementById(name).value = value;
      const newError = document.getElementById("form-error");
      newError.textContent = err.message;
      newError.classList.remove("hidden");
    }
  }
}

async function start() {
  const user = await initLayout();
  if (!user) {
    location.replace(`/login.html?next=${encodeURIComponent("/checkout.html")}`);
    return;
  }
  try {
    currentCart = await loadCart();
  } catch (err) {
    container.innerHTML = errorBox(err.message);
    return;
  }
  if (currentCart.items.length === 0) return renderEmpty();
  render(user);
}

start();
