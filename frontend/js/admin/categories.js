// Admin categories: list, create, edit, delete.

import { catalog } from "../api.js";
import { errorBox, html, showToast } from "../ui.js";
import { adminApi } from "./admin-api.js";
import { requireAdmin } from "./layout.js";

const form = document.getElementById("category-form");
let categories = [];

function showError(message) {
  const el = document.getElementById("form-error");
  el.textContent = message;
  el.classList.toggle("hidden", !message);
}

function resetForm() {
  form.reset();
  form.elements.category_id.value = "";
  document.getElementById("form-title").textContent = "New category";
  document.getElementById("cancel-edit").classList.add("hidden");
  showError("");
}

async function loadList() {
  const table = document.getElementById("categories-table");
  try {
    categories = await catalog.categories();
    table.innerHTML = categories.length
      ? html`<table class="w-full text-sm">
          <thead class="border-b border-stone-100 text-left text-stone-500">
            <tr><th class="p-4 font-medium">Name</th><th class="p-4 font-medium">Slug</th><th class="p-4 font-medium">Description</th><th class="p-4"><span class="sr-only">Actions</span></th></tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            ${categories.map((c) => html`
              <tr>
                <td class="p-4 font-medium"><a href="/admin/products.html?category=${encodeURIComponent(c.slug)}" class="hover:underline">${c.name}</a></td>
                <td class="p-4 font-mono text-xs text-stone-500">${c.slug}</td>
                <td class="p-4 text-stone-600">${c.description ?? ""}</td>
                <td class="p-4 text-right whitespace-nowrap">
                  <button type="button" data-edit="${c.id}" class="font-medium underline">Edit</button>
                  <button type="button" data-delete="${c.id}" class="ml-3 text-red-700 underline">Delete</button>
                </td>
              </tr>`)}
          </tbody>
        </table>`
      : html`<p class="p-8 text-center text-sm text-stone-500">No categories yet.</p>`;
  } catch (err) {
    table.innerHTML = html`<div class="p-4">${errorBox(err.message, "light")}</div>`;
  }
}

document.getElementById("categories-table").addEventListener("click", async (event) => {
  const edit = event.target.closest("button[data-edit]");
  const del = event.target.closest("button[data-delete]");
  if (edit) {
    const c = categories.find((x) => x.id === Number(edit.dataset.edit));
    form.elements.category_id.value = c.id;
    form.elements.name.value = c.name;
    form.slug.value = c.slug;
    form.description.value = c.description ?? "";
    document.getElementById("form-title").textContent = `Edit "${c.name}"`;
    document.getElementById("cancel-edit").classList.remove("hidden");
    form.elements.name.focus();
  } else if (del) {
    const c = categories.find((x) => x.id === Number(del.dataset.delete));
    if (!confirm(`Delete the category "${c.name}"?`)) return;
    try {
      await adminApi.deleteCategory(c.id);
      showToast("Category deleted", "success");
      loadList();
    } catch (err) {
      showToast(err.message, "error"); // e.g. "Category still has products"
    }
  }
});

document.getElementById("cancel-edit").addEventListener("click", resetForm);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  showError("");
  const name = form.elements.name.value.trim();
  if (!name) return showError("Name is required.");
  const data = { name, description: form.description.value.trim() || null };
  const slug = form.slug.value.trim();
  if (slug) data.slug = slug;

  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    if (form.elements.category_id.value) await adminApi.updateCategory(form.elements.category_id.value, data);
    else await adminApi.createCategory(data);
    showToast("Category saved", "success");
    resetForm();
    loadList();
  } catch (err) {
    showError(err.message);
  } finally {
    button.disabled = false;
  }
});

async function start() {
  await requireAdmin();
  loadList();
}

start();
