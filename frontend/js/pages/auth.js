// Login and signup pages (both use this file).
//
// After success we go to ?next=... (e.g. /checkout.html), or the home page.
// safeNextUrl() blocks links to other websites.
// The guest's cart (kept in this browser) is merged into the account first.

import { auth } from "../api.js";
import { initLayout } from "../layout.js";
import { initCart } from "../store.js";
import { safeNextUrl } from "../ui.js";

const next = safeNextUrl(new URLSearchParams(location.search).get("next"));
const errorBox = document.getElementById("form-error");

function showError(message) {
  errorBox.textContent = message;
  errorBox.classList.remove("hidden");
}

function clearError() {
  errorBox.textContent = "";
  errorBox.classList.add("hidden");
}

/** Simple checks in the browser for quick feedback. The server checks again. */
function validate(data) {
  const problems = [];
  if ("full_name" in data && !data.full_name.trim()) problems.push("Please enter your name.");
  if (!/^\S+@\S+\.\S+$/.test(data.email)) problems.push("Please enter a valid email.");
  if (!data.password) problems.push("Please enter your password.");
  else if ("full_name" in data && data.password.length < 8) problems.push("Password must be at least 8 characters.");
  return problems;
}

function setUpForm(form, submit) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearError();
    const data = Object.fromEntries(new FormData(form));
    const problems = validate(data);
    if (problems.length) return showError(problems.join("\n"));

    const button = form.querySelector("button[type=submit]");
    const label = button.textContent;
    button.disabled = true;
    button.textContent = "Please wait…";
    try {
      const user = await submit(data);
      await initCart(user); // send the guest cart to the server, then forget it here
      location.href = next;
    } catch (err) {
      showError(err.message);
      button.disabled = false;
      button.textContent = label;
    }
  });
}

async function start() {
  // Keep ?next= when switching between "Log in" and "Sign up".
  const switchLink = document.getElementById("switch-link");
  if (next !== "/") {
    switchLink.href += `?next=${encodeURIComponent(next)}`;
    if (next.startsWith("/checkout")) {
      document.getElementById("next-hint").textContent = "Log in or create an account to check out.";
    }
  }

  const user = await initLayout();
  // Already logged in? No need to be here.
  if (user) {
    location.replace(next);
    return;
  }

  const loginForm = document.getElementById("login-form");
  const signupForm = document.getElementById("signup-form");
  if (loginForm) setUpForm(loginForm, (d) => auth.login(d.email, d.password));
  if (signupForm) {
    setUpForm(signupForm, (d) => auth.signup({ full_name: d.full_name, email: d.email, password: d.password }));
  }
  document.getElementById("email").focus();
}

start();
