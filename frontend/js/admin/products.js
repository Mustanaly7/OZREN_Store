// Admin products list: search, filter, show/hide, delete, and links to edit.

import { catalog } from "../api.js";
import { errorBox, formatPrice, html, productImage, showToast } from "../ui.js";
import { adminApi } from "./admin-api.js";
import { requireAdmin } from "./layout.js";

const params = () => new URLSearchParams(location.search);

function setParams(changes) {
  const p = params();
  for (const [key, value] of Object.entries(changes)) {
    if (!value) p.delete(key);
    else p.set(key, value);
  }
  history.pushState(null, "", `?${p}`);
}

function totalStock(product) {
  return product.variants.reduce((sum, v) => sum + v.stock, 0);
}

async function loadList() {
  const p = params();
  const form = document.getElementById("product-filters");
  form.q.value = p.get("q") ?? "";
  form.category.value = p.get("category") ?? "";
  const table = document.getElementById("products-table");

  try {
    const page = await adminApi.products({ q: p.get("q"), category: p.get("category"), page: p.get("page") ?? 1, page_size: 20, sort: "name" });
    table.innerHTML = page.items.length
      ? html`<table class="w-full text-sm">
          <thead class="border-b border-stone-100 text-left text-stone-500">
            <tr><th class="p-4 font-medium">Product</th><th class="p-4 font-medium">Category</th><th class="p-4 font-medium">Price</th>
                <th class="p-4 font-medium">Stock</th><th class="p-4 font-medium">Visible</th><th class="p-4"><span class="sr-only">Actions</span></th></tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            ${page.items.map((prod) => {
              const stock = totalStock(prod);
              return html`
                <tr class="${prod.is_active ? "" : "bg-stone-50 text-stone-500"}">
                  <td class="p-4">
                    <a href="/admin/product.html?id=${prod.id}" class="flex items-center gap-3 font-medium hover:underline">
                      <span class="h-12 w-12 shrink-0 overflow-hidden rounded-lg">${productImage(prod)}</span>
                      <span>${prod.name}<span class="block text-xs font-normal text-stone-500">${prod.variants.length} variants</span></span>
                    </a>
                  </td>
                  <td class="p-4">${prod.category.name}</td>
                  <td class="p-4">${formatPrice(prod.price)}</td>
                  <td class="p-4 font-medium ${stock === 0 ? "text-red-700" : ""}">${stock === 0 ? "Sold out" : stock}</td>
                  <td class="p-4">
                    <button type="button" data-toggle="${prod.id}" data-active="${prod.is_active ? "1" : ""}" role="switch" aria-checked="${prod.is_active}"
                      aria-label="Visible in shop" class="relative h-6 w-11 rounded-full transition ${prod.is_active ? "bg-emerald-600" : "bg-stone-300"}">
                      <span class="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${prod.is_active ? "left-5" : "left-0.5"}"></span>
                    </button>
                  </td>
                  <td class="p-4 text-right whitespace-nowrap">
                    <a href="/admin/product.html?id=${prod.id}" class="font-medium underline">Edit</a>
                    <button type="button" data-delete="${prod.id}" data-name="${prod.name}" class="ml-3 text-red-700 underline">Delete</button>
                  </td>
                </tr>`;
            })}
          </tbody>
        </table>`
      : html`<p class="p-8 text-center text-sm text-stone-500">No products found.</p>`;

    document.getElementById("pagination").innerHTML = html`
      <span class="text-stone-500">${page.total} product${page.total === 1 ? "" : "s"}</span>
      ${page.pages > 1 && html`<span class="flex items-center gap-2">
        <button type="button" data-page="${page.page - 1}" ${page.page <= 1 ? "disabled" : ""} class="rounded-lg border px-3 py-1 disabled:opacity-40">←</button>
        Page ${page.page} of ${page.pages}
        <button type="button" data-page="${page.page + 1}" ${page.page >= page.pages ? "disabled" : ""} class="rounded-lg border px-3 py-1 disabled:opacity-40">→</button>
      </span>`}`;
  } catch (err) {
    table.innerHTML = html`<div class="p-4">${errorBox(err.message, "light")}</div>`;
  }
}

document.getElementById("product-filters").addEventListener("submit", (event) => {
  event.preventDefault();
  setParams({ q: event.target.q.value.trim(), category: event.target.category.value, page: "" });
  loadList();
});

document.getElementById("pagination").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-page]");
  if (!button || button.disabled) return;
  setParams({ page: button.dataset.page });
  loadList();
});

document.getElementById("products-table").addEventListener("click", async (event) => {
  const toggle = event.target.closest("button[data-toggle]");
  const del = event.target.closest("button[data-delete]");
  try {
    if (toggle) {
      toggle.disabled = true;
      const nowActive = !toggle.dataset.active;
      await adminApi.updateProduct(toggle.dataset.toggle, { is_active: nowActive });
      showToast(nowActive ? "Product is visible in the shop" : "Product hidden from the shop", "success");
      loadList();
    } else if (del) {
      const ok = confirm(`Delete "${del.dataset.name}" and all its variants?\n\nPast orders keep their copy. To keep the product but hide it, use the Visible switch instead.`);
      if (!ok) return;
      await adminApi.deleteProduct(del.dataset.delete);
      showToast("Product deleted", "success");
      loadList();
    }
  } catch (err) {
    showToast(err.message, "error");
    loadList();
  }
});

window.addEventListener("popstate", loadList);

async function start() {
  await requireAdmin();
  const categories = await catalog.categories().catch(() => []);
  document.querySelector("#product-filters select[name=category]").insertAdjacentHTML(
    "beforeend",
    String(html`${categories.map((c) => html`<option value="${c.slug}">${c.name}</option>`)}`),
  );
  loadList();
}

start();
