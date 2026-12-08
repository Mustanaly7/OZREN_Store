# OZREN — Shoe Store

A full-stack e-commerce store for a single shoe brand, built as a portfolio project.

**Stack:** FastAPI · SQLAlchemy 2 · Alembic · PostgreSQL 16 · plain HTML + Tailwind CSS + vanilla JavaScript + Redux Toolkit · uv

## Features

**Shop**
- Browse by category, search, filter by size, color and price, sort, and paginate
- Product pages with color and size pickers and live stock ("Only 2 left!")
- Shopping cart managed with **Redux** in the browser. Guests' carts are kept in the browser (localStorage, 7 days); logged-in carts are saved in PostgreSQL and follow you to other devices. When you log in, your guest cart is merged into your account.
- Checkout with a shipping form, a mock payment step, order history, and cancelling unpaid orders

**Admin dashboard** (`/admin/`)
- Revenue, order counts, low-stock warnings and recent orders
- Orders: search, filter by status, mark as paid or shipped, cancel (which restocks)
- Products: create, edit, hide or delete; photo upload; add sizes and colors in bulk; edit stock inline
- Categories: create, edit, delete

**Engineering details**
- Passwords hashed with bcrypt. The login token (JWT) is kept in an **httpOnly cookie**, never in localStorage.
- Admin access is enforced on the server (`require_admin`) for every admin endpoint
- Orders are placed in **one database transaction** with `SELECT … FOR UPDATE` row locks, so two customers can't buy the last pair. A test proves this with two threads racing for it.
- Order items copy the price at purchase time, so changing a price later never changes old orders
- HTML built from data is escaped by one helper (XSS-safe); uploads are checked by their file contents, not their names
- Automated tests that run inside a database transaction that is rolled back, so they never leave data behind

## Run it locally (Windows / PowerShell)

Requirements: [Docker Desktop](https://www.docker.com/products/docker-desktop/) and [uv](https://docs.astral.sh/uv/).

```powershell
# 1. Settings: copy the example and fill in your own values
Copy-Item .env.example .env
#    then edit .env: set JWT_SECRET to a long random string, and ADMIN_EMAIL / ADMIN_PASSWORD

# 2. Start PostgreSQL (port 5433)
docker compose up -d

# 3. Install, create the tables, add sample shoes, create the admin
cd backend
uv sync
uv run alembic upgrade head
uv run python -m app.scripts.seed
uv run python -m app.scripts.create_admin

# 4. Run the backend (API only)
uv run fastapi dev app/main.py
```

**5. Run the frontend.** The frontend is plain static files, so any static file server works.
The easiest: open `frontend/index.html` in VS Code and click **Go Live**
(the [Live Server](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer) extension).
`.vscode/settings.json` makes Live Server serve the `frontend` folder at http://127.0.0.1:5500.

| URL | What |
|---|---|
| http://127.0.0.1:5500 | The shop (Live Server) |
| http://127.0.0.1:5500/admin/ | Admin dashboard (log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`) |
| http://127.0.0.1:8000/docs | Interactive API docs |

## How the two halves fit together

```
 Browser ── loads pages ──▶  frontend/  (static HTML/CSS/JS: any static host)
    │
    └──── fetch() JSON ────▶  backend/   (FastAPI: /api/... only) ──▶ PostgreSQL
```

- The backend serves **only** the API (`/api/...`), the API docs (`/docs`) and uploaded photos (`/media/...`).
- The frontend keeps the cart in a Redux store ([`frontend/js/store.js`](frontend/js/store.js)).
  Redux Toolkit loads from a CDN as an ES module, so there's still no Node build step.
- The frontend gets all its data (products, prices, orders, saved carts) from the API. The API address is set in
  [`frontend/js/config.js`](frontend/js/config.js): on your computer it's `http://127.0.0.1:8000`
  automatically; once deployed it's `PRODUCTION_API`.
- The backend only accepts browser calls from the frontends listed in `CORS_ORIGINS`.
- Locally, keep both on the same hostname (both `127.0.0.1` or both `localhost`), or the browser won't send the login cookie.

## Deploying

1. **Backend** (any Python host, e.g. Render, Railway, Fly.io, a VPS) with a managed PostgreSQL.
   Run `uv run alembic upgrade head`, then start it with `uv run fastapi run app/main.py`.
   Set these environment variables:
   - `DATABASE_URL`, a long random `JWT_SECRET`, `ADMIN_EMAIL` / `ADMIN_PASSWORD`
   - `COOKIE_SECURE=true` (HTTPS)
   - `CORS_ORIGINS=["https://<your frontend address>"]`
   - Uploaded photos are saved to `MEDIA_DIR`, so give the host a persistent disk there.
2. **Frontend** (any static host, e.g. Netlify, Vercel, Cloudflare Pages, GitHub Pages):
   put the backend's address in `PRODUCTION_API` in `frontend/js/config.js`, then publish the
   `frontend` folder as the site root.
3. **Login cookies.** Best: put both on one domain, e.g. `ozren.com` (frontend) and
   `api.ozren.com` (backend). Then the default `COOKIE_SAMESITE=lax` just works.
   If they must live on unrelated domains (e.g. `*.netlify.app` and `*.onrender.com`), set
   `COOKIE_SAMESITE=none` (needs `COOKIE_SECURE=true`). Be aware that some browsers (Safari,
   and Chrome with strict privacy settings) block such cross-site cookies, so logins may not stick
   there. A shared domain avoids that.

Run the tests with `uv run pytest`.

> Postgres runs on host port **5433**, not 5432, so it doesn't clash with a locally installed PostgreSQL.

## Project layout

```
backend/
  app/
    main.py          app setup, CORS, routers, error handlers, /media files
    config.py        settings from .env
    models/          SQLAlchemy tables (users, categories, products, variants, orders)
    schemas/         Pydantic request/response shapes
    routers/         thin HTTP endpoints
    services/        business logic (catalog, cart, orders, uploads, auth)
    scripts/         seed + create_admin
  alembic/           database migrations
  tests/
frontend/
  *.html             shop pages
  admin/*.html       admin pages
  js/                one ES module per page + shared helpers
media/               uploaded product photos
```
