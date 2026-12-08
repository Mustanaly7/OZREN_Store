// Small wrapper around fetch() for talking to our FastAPI backend.
//
// - The backend runs on its own server (see config.js), so every path gets
//   API_BASE in front of it.
// - credentials: "include" makes the browser send our httpOnly login cookie
//   to that other port. JavaScript itself never sees the token.
// - Errors from FastAPI ({"detail": ...}) become a readable ApiError message.

import { API_BASE } from "./config.js";

export class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

/** Build "http://127.0.0.1:8000/api/products?size=42&sort=price_asc", skipping empty values. */
function buildUrl(path, query) {
  path = API_BASE + path;
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Turn FastAPI's error body into one human-readable string. */
function errorMessage(data, status) {
  const detail = data?.detail;
  if (typeof detail === "string") return detail;
  // 422 validation errors: a list like [{loc: ["body", "password"], msg: "..."}]
  if (Array.isArray(detail)) {
    return detail
      .map((err) => {
        const field = err.loc?.[err.loc.length - 1];
        const msg = String(err.msg).replace(/^Value error, /, "");
        return field && field !== "body" ? `${field}: ${msg}` : msg;
      })
      .join("\n");
  }
  return `Something went wrong (error ${status}). Please try again.`;
}

// Give up on a request after this long, so a stuck server never leaves the page
// spinning forever. The user gets a clear message instead.
const REQUEST_TIMEOUT_MS = 15000;

export async function api(path, { method = "GET", body, query } = {}) {
  let response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      credentials: "include",
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    // fetch() only throws when there is no response at all: server stopped,
    // network down, or our timeout fired. (HTTP errors like 404 don't throw.)
    const message =
      err.name === "TimeoutError"
        ? "The server is taking too long to answer. Please try again."
        : `Can't reach the OZREN API at ${API_BASE}. Is the backend running? (cd backend, then: uv run fastapi dev app/main.py)`;
    throw new ApiError(0, message, null);
  }

  // 204 No Content has no body; other responses should be JSON.
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, errorMessage(data, response.status), data);
  return data;
}

// ---- Auth helpers ----

export const auth = {
  /** The logged-in user, or null for guests. */
  async me() {
    try {
      return await api("/api/auth/me");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  },
  login: (email, password) => api("/api/auth/login", { method: "POST", body: { email, password } }),
  signup: (data) => api("/api/auth/signup", { method: "POST", body: data }),
  logout: () => api("/api/auth/logout", { method: "POST" }),
};

// ---- Cart helpers (each returns the whole updated cart) ----
// Pages don't call these directly: they go through store.js, which keeps the
// Redux cart state in step with the server.

export const cart = {
  // Guests: price the cart kept in the browser (nothing is saved on the server).
  preview: (items) => api("/api/cart/preview", { method: "POST", body: { items } }),
  // Logged in: the cart saved in the database.
  merge: (items) => api("/api/cart/merge", { method: "POST", body: { items } }),
  get: () => api("/api/cart"),
  add: (variantId, quantity = 1) => api("/api/cart/items", { method: "POST", body: { variant_id: variantId, quantity } }),
  update: (variantId, quantity) => api(`/api/cart/items/${variantId}`, { method: "PATCH", body: { quantity } }),
  remove: (variantId) => api(`/api/cart/items/${variantId}`, { method: "DELETE" }),
};

// ---- Order helpers ----

export const orders = {
  place: (data) => api("/api/orders", { method: "POST", body: data }),
  list: () => api("/api/orders"),
  get: (id) => api(`/api/orders/${encodeURIComponent(id)}`),
  pay: (id) => api(`/api/orders/${encodeURIComponent(id)}/pay`, { method: "POST" }),
  cancel: (id) => api(`/api/orders/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
};

// ---- Catalog helpers ----

export const catalog = {
  categories: () => api("/api/categories"),
  products: (query) => api("/api/products", { query }),
  product: (slug) => api(`/api/products/${encodeURIComponent(slug)}`),
  filters: () => api("/api/products/filters"),
};