// One order: the mock payment step, then the receipt.
// URL: /order.html?id=12

import { ApiError, orders } from "../api.js";
import { initLayout } from "../layout.js";
import { errorBox, formatDate, formatPrice, html, showToast, statusBadge } from "../ui.js";

const container = document.getElementById("order");
const orderId = new URLSearchParams(location.search).get("id");

function paymentBox(order) {
  return html`
    <section class="rounded-3xl bg-stone-900 p-6 text-white sm:p-8">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-lg font-bold">Payment</h2>
        <span class="rounded-full bg-orange-500/20 px-3 py-1 text-xs font-semibold text-orange-300">Test mode</span>
      </div>
      <p class="mt-2 text-sm text-stone-300">
        This is a demo store: no card is needed and no real money is charged.
        Your pairs are reserved while the order awaits payment.
      </p>
      <div class="mt-6 flex flex-wrap items-center gap-4">
        <button id="pay-btn" type="button" class="rounded-full bg-orange-600 px-8 py-4 font-semibold hover:bg-orange-500 disabled:opacity-60">
          Pay ${formatPrice(order.total_amount)}
        </button>
        <button id="cancel-btn" type="button" class="text-sm text-stone-300 underline hover:text-white">Cancel order</button>
      </div>
    </section>`;
}

function statusMessage(order) {
  const messages = {
    paid: ["Thank you! Your order is confirmed.", `Paid on ${formatDate(order.paid_at)}. We'll let you know when it ships.`],
    shipped: ["Your order is on its way!", "It should arrive in 2–4 business days."],
    cancelled: ["This order was cancelled.", "The pairs went back into stock. You were not charged."],
  };
  const [title, text] = messages[order.status] ?? [];
  if (!title) return "";
  const tone = order.status === "cancelled" ? "bg-stone-100 ring-stone-200" : "bg-emerald-50 ring-emerald-200";
  return html`<section class="rounded-3xl p-6 ring-1 ${tone}">
    <p class="text-lg font-bold">${title}</p><p class="mt-1 text-sm text-stone-600">${text}</p>
  </section>`;
}

function render(order) {
  document.title = `Order #${order.id} · OZREN`;
  container.innerHTML = html`
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-3xl font-bold">Order #${order.id}</h1>
        <p class="mt-1 text-sm text-stone-500">Placed ${formatDate(order.created_at)}</p>
      </div>
      ${statusBadge(order.status)}
    </div>

    <div class="mt-8 space-y-6">
      ${order.status === "pending" ? paymentBox(order) : statusMessage(order)}

      <section class="rounded-3xl bg-white p-6 ring-1 ring-stone-200 sm:p-8">
        <h2 class="text-lg font-bold">Items</h2>
        <ul class="mt-4 divide-y divide-stone-100">
          ${order.items.map((item) => html`
            <li class="flex justify-between gap-4 py-3 text-sm">
              <div>
                <p class="font-medium">${item.product_name}</p>
                <p class="text-stone-500">${item.color} · Size ${item.size} · ${formatPrice(item.unit_price)} × ${item.quantity}</p>
              </div>
              <p class="font-medium">${formatPrice(item.line_total)}</p>
            </li>`)}
        </ul>
        <dl class="mt-4 space-y-2 border-t border-stone-200 pt-4 text-sm">
          <div class="flex justify-between"><dt class="text-stone-500">Shipping</dt><dd class="text-emerald-700">Free</dd></div>
          <div class="flex justify-between text-base font-bold"><dt>Total</dt><dd>${formatPrice(order.total_amount)}</dd></div>
        </dl>
      </section>

      <section class="rounded-3xl bg-white p-6 text-sm ring-1 ring-stone-200 sm:p-8">
        <h2 class="text-lg font-bold">Shipping to</h2>
        <address class="mt-3 not-italic leading-relaxed text-stone-600">
          ${order.shipping_name}<br>${order.shipping_address}<br>
          ${order.shipping_postal_code} ${order.shipping_city}<br>${order.shipping_country}
          ${order.shipping_phone && html`<br>${order.shipping_phone}`}
        </address>
      </section>
    </div>`;
}

container.addEventListener("click", async (event) => {
  const button = event.target.closest("#pay-btn, #cancel-btn");
  if (!button || button.disabled) return;
  const paying = button.id === "pay-btn";
  if (!paying && !confirm("Cancel this order? The pairs will be released.")) return;

  button.disabled = true;
  if (paying) button.textContent = "Processing payment…";
  try {
    const order = paying ? await orders.pay(orderId) : await orders.cancel(orderId);
    render(order);
    showToast(paying ? "Payment successful!" : "Order cancelled", paying ? "success" : "info");
  } catch (err) {
    showToast(err.message, "error");
    render(await orders.get(orderId)); // show the real current state
  }
});

async function start() {
  const user = await initLayout();
  if (!user) {
    location.replace(`/login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
    return;
  }
  if (!orderId) {
    container.innerHTML = errorBox("No order selected.");
    return;
  }
  try {
    render(await orders.get(orderId));
  } catch (err) {
    container.innerHTML = errorBox(err instanceof ApiError && err.status === 404 ? "Order not found." : err.message);
  }
}

start();
