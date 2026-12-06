// Admin login page. Uses /api/auth/admin/login, which only accepts admin accounts.

import { auth } from "../api.js";
import { safeNextUrl } from "../ui.js";
import { adminApi } from "./admin-api.js";

const form = document.getElementById("admin-login-form");
const errorEl = document.getElementById("form-error");
// Only go back to admin pages after login.
const requested = safeNextUrl(new URLSearchParams(location.search).get("next"), "/admin/");
const next = requested.startsWith("/admin/") && !requested.startsWith("/admin/login") ? requested : "/admin/";

function showError(message) {
  errorEl.textContent = message;
  errorEl.classList.remove("hidden");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorEl.classList.add("hidden");
  const { email, password } = Object.fromEntries(new FormData(form));
  if (!email || !password) return showError("Please enter your email and password.");

  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Signing in…";
  try {
    await adminApi.login(email, password);
    location.href = next;
  } catch (err) {
    showError(err.message);
    button.disabled = false;
    button.textContent = "Sign in";
  }
});

// Already signed in as admin? Go straight to the dashboard.
auth.me().then((user) => {
  if (user?.role === "admin") location.replace(next);
}).catch(() => {});
document.getElementById("email").focus();
