// API helpers for the admin pages. The server checks the admin role on every
// call (require_admin), so these only work when logged in as an admin.

import { api, ApiError } from "../api.js";
import { API_BASE } from "../config.js";

export const adminApi = {
  login: (email, password) => api("/api/auth/admin/login", { method: "POST", body: { email, password } }),
  stats: () => api("/api/admin/stats"),

  // Categories
  createCategory: (data) => api("/api/admin/categories", { method: "POST", body: data }),
  updateCategory: (id, data) => api(`/api/admin/categories/${id}`, { method: "PATCH", body: data }),
  deleteCategory: (id) => api(`/api/admin/categories/${id}`, { method: "DELETE" }),

  // Products
  products: (query) => api("/api/admin/products", { query }),
  product: (id) => api(`/api/admin/products/${id}`),
  createProduct: (data) => api("/api/admin/products", { method: "POST", body: data }),
  updateProduct: (id, data) => api(`/api/admin/products/${id}`, { method: "PATCH", body: data }),
  deleteProduct: (id) => api(`/api/admin/products/${id}`, { method: "DELETE" }),
  deleteImage: (id) => api(`/api/admin/products/${id}/image`, { method: "DELETE" }),

  // Variants
  createVariant: (productId, data) => api(`/api/admin/products/${productId}/variants`, { method: "POST", body: data }),
  updateVariant: (id, data) => api(`/api/admin/variants/${id}`, { method: "PATCH", body: data }),
  deleteVariant: (id) => api(`/api/admin/variants/${id}`, { method: "DELETE" }),

  // Orders
  orders: (query) => api("/api/admin/orders", { query }),
  order: (id) => api(`/api/admin/orders/${id}`),
  setOrderStatus: (id, status) => api(`/api/admin/orders/${id}/status`, { method: "PATCH", body: { status } }),

  /** Upload a product photo. Uses FormData (multipart), not JSON. */
  async uploadImage(productId, file) {
    const form = new FormData();
    form.append("file", file);
    const response = await fetch(`${API_BASE}/api/admin/products/${productId}/image`, {
      method: "POST",
      body: form, // the browser sets the multipart Content-Type header itself
      credentials: "include", // send the admin login cookie to the API server
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = typeof data?.detail === "string" ? data.detail : `Upload failed (error ${response.status})`;
      throw new ApiError(response.status, detail, data);
    }
    return data;
  },
};
