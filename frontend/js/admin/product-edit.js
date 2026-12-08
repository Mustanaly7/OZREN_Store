// Admin product editor. /admin/product.html = new product, ?id=5 = edit product 5.

import { catalog } from "../api.js";
import { errorBox, html, productImage, showToast } from "../ui.js";
import { adminApi } from "./admin-api.js";
import { requireAdmin } from "./layout.js";

let productId = new URLSearchParams(location.search).get("id");
let product = null;

const detailsForm = document.getElementById("details-form");

// ---------------------------------------------------------------------
// Details
// ---------------------------------------------------------------------

function fillDetails() {
  detailsForm.elements.name.value = product.name;
  detailsForm.category_id.value = product.category_id;
  detailsForm.price.value = product.price;
  detailsForm.slug.value = product.slug;
  detailsForm.description.value = product.description ?? "";
  detailsForm.is_active.checked = product.is_active;
}

function showDetailsError(message) {
  const el = document.getElementById("details-error");
  el.textContent = message;
  el.classList.toggle("hidden", !message);
}

detailsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showDetailsError("");
  const f = detailsForm;
  if (!f.elements.name.value.trim() || !f.price.value || !f.category_id.value) {
    return showDetailsError("Name, category and price are required.");
  }
  const data = {
    name: f.elements.name.value.trim(),
    category_id: Number(f.category_id.value),
    price: Number(f.price.value).toFixed(2),
    description: f.description.value.trim() || null,
    is_active: f.is_active.checked,
  };
  const slug = f.slug.value.trim();
  if (slug) data.slug = slug;

  const button = f.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    if (productId) {
      product = await adminApi.updateProduct(productId, data);
      showToast("Details saved", "success");
      render();
    } else {
      const created = await adminApi.createProduct(data);
      // Go to the edit URL so photo + variants become available.
      location.href = `/admin/product.html?id=${created.id}&created=1`;
    }
  } catch (err) {
    showDetailsError(err.message);
  } finally {
    button.disabled = false;
  }
});

// ---------------------------------------------------------------------
// Photo
// ---------------------------------------------------------------------

function renderPhoto() {
  document.getElementById("photo-preview").innerHTML = productImage(product);
  document.getElementById("remove-photo").classList.toggle("hidden", !product.image_url);
}

document.getElementById("photo-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = document.getElementById("photo-file").files[0];
  if (!file) return showToast("Choose a photo first", "error");
  if (file.size > 5 * 1024 * 1024) return showToast("That photo is larger than 5 MB", "error");

  const button = event.target.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Uploading…";
  try {
    product = await adminApi.uploadImage(productId, file);
    event.target.reset();
    renderPhoto();
    showToast("Photo uploaded", "success");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = "Upload";
  }
});

document.getElementById("remove-photo").addEventListener("click", async () => {
  if (!confirm("Remove this photo?")) return;
  try {
    product = await adminApi.deleteImage(productId);
    renderPhoto();
  } catch (err) {
    showToast(err.message, "error");
  }
});

// ---------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------

function sizeKey(size) {
  const n = parseFloat(size);
  return Number.isNaN(n) ? Infinity : n;
}

function renderVariants() {
  const variants = [...product.variants].sort((a, b) => a.color.localeCompare(b.color) || sizeKey(a.size) - sizeKey(b.size));
  document.getElementById("variants-table").innerHTML = variants.length
    ? html`<table class="w-full text-sm">
        <thead class="border-b border-stone-100 text-left text-stone-500">
          <tr><th class="py-2 pr-4 font-medium">Color</th><th class="py-2 pr-4 font-medium">Size</th><th class="py-2 pr-4 font-medium">SKU</th>
              <th class="py-2 pr-4 font-medium">Stock</th><th class="py-2"><span class="sr-only">Actions</span></th></tr>
        </thead>
        <tbody class="divide-y divide-stone-100">
          ${variants.map((v) => html`
            <tr data-variant="${v.id}">
              <td class="py-2 pr-4">${v.color}</td>
              <td class="py-2 pr-4">${v.size}</td>
              <td class="py-2 pr-4 font-mono text-xs text-stone-500">${v.sku}</td>
              <td class="py-2 pr-4">
                <input type="number" min="0" value="${v.stock}" data-stock="${v.id}" aria-label="Stock for ${v.color} ${v.size}"
                  class="w-20 rounded-lg border px-2 py-1 ${v.stock === 0 ? "border-red-300 bg-red-50" : "border-stone-300"}">
              </td>
              <td class="py-2 text-right whitespace-nowrap">
                <button type="button" data-save="${v.id}" class="rounded-full bg-stone-900 px-3 py-1 text-xs font-semibold text-white">Save</button>
                <button type="button" data-delete-variant="${v.id}" class="ml-2 text-xs text-red-700 underline">Delete</button>
              </td>
            </tr>`)}
        </tbody>
      </table>`
    : html`<p class="text-sm text-stone-500">No variants yet. Add some below so customers can buy this shoe.</p>`;
}

document.getElementById("variants-table").addEventListener("click", async (event) => {
  const save = event.target.closest("button[data-save]");
  const del = event.target.closest("button[data-delete-variant]");
  try {
    if (save) {
      const id = Number(save.dataset.save);
      const stock = parseInt(document.querySelector(`input[data-stock="${id}"]`).value, 10);
      if (Number.isNaN(stock) || stock < 0) return showToast("Stock must be 0 or more", "error");
      const updated = await adminApi.updateVariant(id, { stock });
      product.variants = product.variants.map((v) => (v.id === id ? updated : v));
      renderVariants();
      showToast("Stock saved", "success");
    } else if (del) {
      if (!confirm("Delete this variant? It will also disappear from customers' carts.")) return;
      const id = Number(del.dataset.deleteVariant);
      await adminApi.deleteVariant(id);
      product.variants = product.variants.filter((v) => v.id !== id);
      renderVariants();
    }
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Press Enter in a stock box = click its Save button.
document.getElementById("variants-table").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.dataset.stock) {
    event.preventDefault();
    document.querySelector(`button[data-save="${event.target.dataset.stock}"]`).click();
  }
});

/** "39-45" -> ["39",...,"45"]; "40, 41, 42.5" -> ["40","41","42.5"] */
function parseSizes(text) {
  const range = text.trim().match(/^(\d+)\s*-\s*(\d+)$/);
  if (range) {
    const [from, to] = [Number(range[1]), Number(range[2])];
    if (to < from || to - from > 30) return [];
    return Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
  }
  return [...new Set(text.split(",").map((s) => s.trim()).filter(Boolean))];
}

document.getElementById("bulk-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const color = form.color.value.trim();
  const sizes = parseSizes(form.sizes.value);
  const stock = parseInt(form.stock.value, 10) || 0;
  if (!color || sizes.length === 0) return showToast("Enter a color and sizes like 39-45", "error");

  const existing = new Set(product.variants.filter((v) => v.color.toLowerCase() === color.toLowerCase()).map((v) => v.size));
  const toAdd = sizes.filter((s) => !existing.has(s));
  if (toAdd.length === 0) return showToast("All those sizes already exist in this color", "info");

  const button = form.querySelector("button");
  button.disabled = true;
  let added = 0;
  try {
    for (const size of toAdd) {
      product.variants.push(await adminApi.createVariant(productId, { size, color, stock }));
      added += 1;
    }
    form.sizes.value = "";
    showToast(`Added ${added} variant${added === 1 ? "" : "s"}`, "success");
  } catch (err) {
    showToast(`Added ${added}, then: ${err.message}`, "error");
  } finally {
    button.disabled = false;
    renderVariants();
  }
});

// ---------------------------------------------------------------------
// Page setup
// ---------------------------------------------------------------------

function render() {
  document.getElementById("page-title").textContent = product.name;
  document.title = `${product.name} · OZREN Admin`;
  const viewLink = document.getElementById("view-in-shop");
  viewLink.href = `/product.html?slug=${encodeURIComponent(product.slug)}`;
  viewLink.classList.toggle("hidden", !product.is_active);
  fillDetails();
  renderPhoto();
  renderVariants();
}

async function start() {
  await requireAdmin();
  const categories = await catalog.categories().catch(() => []);
  detailsForm.category_id.innerHTML = html`<option value="">Choose…</option>${categories.map((c) => html`<option value="${c.id}">${c.name}</option>`)}`;

  if (!productId) {
    detailsForm.elements.name.focus();
    return;
  }
  try {
    product = await adminApi.product(productId);
  } catch (err) {
    document.getElementById("admin-main").innerHTML = errorBox(err.message, "light");
    return;
  }
  document.getElementById("photo-section").classList.remove("hidden");
  document.getElementById("variants-section").classList.remove("hidden");
  render();
  if (new URLSearchParams(location.search).get("created")) {
    showToast("Product created. Now add a photo and sizes.", "success");
    history.replaceState(null, "", `?id=${productId}`);
  }
}

start();
