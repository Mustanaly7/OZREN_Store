// Admin dashboard: key numbers, recent orders, low-stock variants.

import { errorBox, formatDate, formatPrice, html, statusBadge } from "../ui.js";
import { adminApi } from "./admin-api.js";
import { requireAdmin } from "./layout.js";

function statCard(label, value, note = "") {
  return html`
    <div class="rounded-2xl bg-white p-6 ring-1 ring-stone-200">
      <p class="text-sm text-stone-500">${label}</p>
      <p class="mt-2 text-3xl font-bold">${value}</p>
      ${note && html`<p class="mt-1 text-sm text-stone-500">${note}</p>`}
    </div>`;
}

function render(stats) {
  const s = stats.orders_by_status;
  document.getElementById("stats").innerHTML = html`
    ${statCard("Revenue", formatPrice(stats.revenue), "From paid and shipped orders")}
    ${statCard("Orders", stats.orders_total, `${s.pending} awaiting payment · ${s.paid} to ship`)}
    ${statCard("Products", stats.products_active, `${stats.products_total - stats.products_active} hidden`)}
    ${statCard("Customers", stats.customers)}`;

  document.getElementById("recent-orders").innerHTML = stats.recent_orders.length
    ? html`<ul class="divide-y divide-stone-100">
        ${stats.recent_orders.map((o) => html`
          <li>
            <a href="/admin/orders.html?id=${o.id}" class="flex items-center justify-between gap-3 py-3 text-sm hover:bg-stone-50">
              <div>
                <p class="font-medium">#${o.id} · ${o.user.full_name}</p>
                <p class="text-stone-500">${formatDate(o.created_at)}</p>
              </div>
              <div class="flex items-center gap-3">${statusBadge(o.status, "light")}<span class="font-semibold">${formatPrice(o.total_amount)}</span></div>
            </a>
          </li>`)}
      </ul>`
    : html`<p class="text-sm text-stone-500">No orders yet.</p>`;

  document.getElementById("low-stock").innerHTML = stats.low_stock.length
    ? html`<table class="w-full text-sm">
        <thead class="text-left text-stone-500"><tr><th class="pb-2 font-medium">Product</th><th class="pb-2 font-medium">Variant</th><th class="pb-2 text-right font-medium">Stock</th></tr></thead>
        <tbody class="divide-y divide-stone-100">
          ${stats.low_stock.map((v) => html`
            <tr>
              <td class="py-2"><a href="/admin/product.html?id=${v.product_id}" class="font-medium hover:underline">${v.product_name}</a></td>
              <td class="py-2 text-stone-500">${v.color} · ${v.size}</td>
              <td class="py-2 text-right font-semibold ${v.stock === 0 ? "text-red-700" : "text-orange-700"}">${v.stock === 0 ? "Sold out" : v.stock}</td>
            </tr>`)}
        </tbody>
      </table>`
    : html`<p class="text-sm text-stone-500">Everything is well stocked.</p>`;
}

async function start() {
  await requireAdmin();
  try {
    render(await adminApi.stats());
  } catch (err) {
    document.getElementById("stats").innerHTML = html`<div class="col-span-full">${errorBox(err.message, "light")}</div>`;
  }
}

start();
