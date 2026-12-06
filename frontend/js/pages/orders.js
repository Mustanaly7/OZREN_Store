// "My orders": the logged-in customer's order history.

import { orders } from "../api.js";
import { initLayout } from "../layout.js";
import { errorBox, formatDate, formatPrice, html, statusBadge } from "../ui.js";

const container = document.getElementById("orders");

async function start() {
  const user = await initLayout();
  if (!user) {
    location.replace(`/login.html?next=${encodeURIComponent("/orders.html")}`);
    return;
  }

  try {
    const list = await orders.list();
    if (list.length === 0) {
      container.innerHTML = html`
        <div class="rounded-3xl bg-graphite p-12 text-center ring-1 ring-chalk/10">
          <p class="text-lg font-semibold">No orders yet.</p>
          <a href="/shop.html" class="mt-6 inline-block rounded-full bg-chalk px-6 py-3 font-semibold text-asphalt">Start shopping</a>
        </div>`;
      return;
    }
    container.innerHTML = html`
      <ul class="divide-y divide-chalk/10 overflow-hidden rounded-3xl bg-graphite ring-1 ring-chalk/10">
        ${list.map((o) => html`
          <li>
            <a href="/order.html?id=${o.id}" class="flex flex-wrap items-center justify-between gap-4 p-5 hover:bg-chalk/5">
              <div>
                <p class="font-semibold">Order #${o.id}</p>
                <p class="text-sm text-chalk/60">${formatDate(o.created_at)} · ${o.item_count} ${o.item_count === 1 ? "pair" : "pairs"}</p>
              </div>
              <div class="flex items-center gap-4">
                ${statusBadge(o.status)}
                <span class="font-semibold">${formatPrice(o.total_amount)}</span>
                <span aria-hidden="true" class="text-chalk/40">→</span>
              </div>
            </a>
          </li>`)}
      </ul>`;
  } catch (err) {
    container.innerHTML = errorBox(err.message);
  }
}

start();
