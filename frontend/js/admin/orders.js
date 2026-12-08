// Admin orders: list, filter, and open one order to change its status.
// URL keeps the state: /admin/orders.html?status=paid&page=2&id=14

import { errorBox, formatDate, formatPrice, html, showToast, statusBadge } from "../ui.js";
import { adminApi } from "./admin-api.js";
import { requireAdmin } from "./layout.js";

// The buttons an admin sees for each status (must match ALLOWED_TRANSITIONS on the server).
const ACTIONS = {
  pending: [
    { status: "paid", label: "Mark as paid", style: "bg-emerald-700 text-white" },
    { status: "cancelled", label: "Cancel order", style: "border border-stone-300", confirm: true },
  ],
  paid: [
    { status: "shipped", label: "Mark as shipped", style: "bg-sky-700 text-white" },
    { status: "cancelled", label: "Cancel order", style: "border border-stone-300", confirm: true },
  ],
  shipped: [],
  cancelled: [],
};

const params = () => new URLSearchParams(location.search);

function setParams(changes) {
  const p = params();
  for (const [key, value] of Object.entries(changes)) {
    if (value === "" || value === null || value === undefined) p.delete(key);
    else p.set(key, value);
  }
  history.pushState(null, "", `?${p}`);
}

// ---------------------------------------------------------------------
// List
// ---------------------------------------------------------------------

async function loadList() {
  const p = params();
  const table = document.getElementById("orders-table");
  const form = document.getElementById("order-filters");
  form.q.value = p.get("q") ?? "";
  form.status.value = p.get("status") ?? "";

  try {
    const page = await adminApi.orders({ q: p.get("q"), status: p.get("status"), page: p.get("page") ?? 1, page_size: 20 });
    const selected = Number(p.get("id"));
    table.innerHTML = page.items.length
      ? html`<table class="w-full text-sm">
          <thead class="border-b border-stone-100 text-left text-stone-500">
            <tr><th class="py-4 pl-3 pr-1 font-medium sm:p-4">Order</th><th class="px-3 py-4 sm:p-4 font-medium">Customer</th><th class="hidden px-3 py-4 sm:p-4 font-medium xl:table-cell">Date</th>
                <th class="hidden px-3 py-4 sm:p-4 font-medium md:table-cell">Status</th><th class="py-4 pl-1 pr-3 text-right font-medium sm:p-4">Total</th></tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            ${page.items.map((o) => html`
              <tr data-id="${o.id}" class="cursor-pointer hover:bg-stone-50 ${o.id === selected ? "bg-orange-50" : ""}">
                <td class="py-4 pl-3 pr-1 font-semibold sm:p-4"><a href="?id=${o.id}" data-open="${o.id}">#${o.id}</a></td>
                <!-- Narrow screens have no room for the Date column (below xl) or the Status column (below md),
                     so those go in here, under the name. On phones the email is left out; it's on the order details. -->
                <td class="px-3 py-4 sm:p-4"><p class="font-medium">${o.user.full_name}</p><p class="hidden text-stone-500 sm:block">${o.user.email}</p>
                  <p class="text-stone-500 xl:hidden">${formatDate(o.created_at)}</p>
                  <div class="mt-1.5 md:hidden">${statusBadge(o.status, "light")}</div></td>
                <td class="hidden whitespace-nowrap px-3 py-4 sm:p-4 text-stone-500 xl:table-cell">${formatDate(o.created_at)}</td>
                <td class="hidden px-3 py-4 sm:p-4 md:table-cell">${statusBadge(o.status, "light")}</td>
                <td class="whitespace-nowrap py-4 pl-1 pr-3 text-right font-semibold sm:p-4">${formatPrice(o.total_amount)}</td>
              </tr>`)}
          </tbody>
        </table>`
      : html`<p class="p-8 text-center text-sm text-stone-500">No orders found.</p>`;

    const nav = document.getElementById("pagination");
    nav.innerHTML = html`
      <span class="text-stone-500">${page.total} order${page.total === 1 ? "" : "s"}</span>
      ${page.pages > 1 && html`<span class="flex items-center gap-2">
        <button type="button" data-page="${page.page - 1}" ${page.page <= 1 ? "disabled" : ""} class="rounded-lg border px-3 py-1 disabled:opacity-40">←</button>
        Page ${page.page} of ${page.pages}
        <button type="button" data-page="${page.page + 1}" ${page.page >= page.pages ? "disabled" : ""} class="rounded-lg border px-3 py-1 disabled:opacity-40">→</button>
      </span>`}`;
  } catch (err) {
    table.innerHTML = html`<div class="p-4">${errorBox(err.message, "light")}</div>`;
  }
}

// ---------------------------------------------------------------------
// Detail panel
// ---------------------------------------------------------------------

function renderDetail(order) {
  const panel = document.getElementById("order-detail");
  panel.classList.remove("hidden");
  panel.innerHTML = html`
    <div class="flex items-start justify-between gap-3">
      <div>
        <h2 class="text-xl font-bold">Order #${order.id}</h2>
        <p class="text-sm text-stone-500">${formatDate(order.created_at)}</p>
      </div>
      <button type="button" data-close class="text-stone-400 hover:text-stone-900" aria-label="Close">✕</button>
    </div>
    <div class="mt-3">${statusBadge(order.status, "light")}
      ${order.paid_at && html`<span class="ml-2 text-xs text-stone-500">Paid ${formatDate(order.paid_at)}</span>`}</div>

    <div class="mt-6 grid gap-4 text-sm sm:grid-cols-2">
      <div>
        <h3 class="font-semibold">Customer</h3>
        <p class="mt-1">${order.user.full_name}</p><p class="text-stone-500">${order.user.email}</p>
      </div>
      <div>
        <h3 class="font-semibold">Ship to</h3>
        <address class="mt-1 not-italic text-stone-600">
          ${order.shipping_name}<br>${order.shipping_address}<br>${order.shipping_postal_code} ${order.shipping_city}<br>${order.shipping_country}
          ${order.shipping_phone && html`<br>${order.shipping_phone}`}
        </address>
      </div>
    </div>

    <ul class="mt-6 divide-y divide-stone-100 border-y border-stone-100 text-sm">
      ${order.items.map((i) => html`
        <li class="flex justify-between gap-3 py-2">
          <div><p class="font-medium">${i.product_name}</p><p class="text-stone-500">${i.color} · ${i.size} · ${i.sku}</p></div>
          <p class="whitespace-nowrap">${i.quantity} × ${formatPrice(i.unit_price)}</p>
        </li>`)}
    </ul>
    <p class="mt-3 flex justify-between font-bold"><span>Total</span><span>${formatPrice(order.total_amount)}</span></p>

    ${ACTIONS[order.status].length > 0 && html`
      <div class="mt-6 flex flex-wrap gap-3">
        ${ACTIONS[order.status].map((a) => html`
          <button type="button" data-status="${a.status}" data-confirm="${a.confirm ? "1" : ""}"
            class="rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-50 ${a.style}">${a.label}</button>`)}
      </div>
      ${ACTIONS[order.status].some((a) => a.status === "cancelled") &&
        html`<p class="mt-2 text-xs text-stone-500">Cancelling puts the pairs back in stock.</p>`}`}`;
}

async function openOrder(id) {
  if (!id) {
    document.getElementById("order-detail").classList.add("hidden");
    return;
  }
  try {
    renderDetail(await adminApi.order(id));
  } catch (err) {
    showToast(err.message, "error");
  }
}

// ---------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------

document.getElementById("order-filters").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  setParams({ q: form.q.value.trim(), status: form.status.value, page: "" });
  loadList();
});

document.getElementById("orders-table").addEventListener("click", (event) => {
  const row = event.target.closest("tr[data-id]");
  if (!row) return;
  event.preventDefault();
  setParams({ id: row.dataset.id });
  loadList();
  openOrder(row.dataset.id);
});

document.getElementById("pagination").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-page]");
  if (!button || button.disabled) return;
  setParams({ page: button.dataset.page });
  loadList();
});

document.getElementById("order-detail").addEventListener("click", async (event) => {
  if (event.target.closest("[data-close]")) {
    setParams({ id: "" });
    openOrder(null);
    loadList();
    return;
  }
  const button = event.target.closest("button[data-status]");
  if (!button) return;
  if (button.dataset.confirm && !confirm("Cancel this order? Its pairs go back into stock.")) return;

  const id = params().get("id");
  button.disabled = true;
  try {
    renderDetail(await adminApi.setOrderStatus(id, button.dataset.status));
    showToast("Order updated", "success");
    loadList();
  } catch (err) {
    showToast(err.message, "error");
    openOrder(id);
  }
});

window.addEventListener("popstate", () => {
  loadList();
  openOrder(params().get("id"));
});

async function start() {
  await requireAdmin();
  loadList();
  openOrder(params().get("id"));
}

start();
