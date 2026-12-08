// Where the FastAPI backend (the API) lives.
//
// The frontend is just static files (HTML/CSS/JS) and the backend is a separate
// server, so every API call needs the backend's full address.

// ⬇ When you deploy the backend, put its public address here (no slash at the end),
//   e.g. "https://api.ozren.com". Then redeploy the frontend.
const PRODUCTION_API = "https://api.example.com";

// On your own computer the backend runs on port 8000.
// We reuse the page's own hostname on purpose: if the page is on 127.0.0.1,
// the API must be on 127.0.0.1 too (not "localhost"). Browsers treat those as
// different sites and would then refuse to send our login cookie.
const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);

export const API_BASE = isLocal ? `${location.protocol}//${location.hostname}:8000` : PRODUCTION_API;
