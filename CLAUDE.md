# OZREN — Shoe Store

Fullstack e-commerce store for a single shoe brand, "OZREN". This is a portfolio/learning project, and the owner is a beginner. Build it phase by phase, explain what was built and how to run it after each phase, and wait for the owner to test before moving on.

## Stack
- **Backend:** FastAPI (Python 3.12+), SQLAlchemy 2.x, Alembic migrations, Pydantic v2 / pydantic-settings
- **Database:** PostgreSQL 16 (Docker)
- **Frontend:** plain HTML + Tailwind CSS + vanilla JavaScript (no framework, no Node build). Cart state uses **Redux Toolkit**, imported as an ES module from jsDelivr (`@reduxjs/toolkit@2.16.0/+esm`) in `js/store.js`. Frontend and backend are **separate, separately deployable apps**: FastAPI serves only the API (`/api`, `/docs`, `/media`); `frontend/` is static files (locally via VS Code Live Server "Go Live" at http://127.0.0.1:5500, later any static host). The frontend calls `API_BASE` from `js/config.js` (locally: page hostname + port 8000, so cookies stay same-site; deployed: `PRODUCTION_API`) with `credentials: "include"`. The backend's CORS allows only `CORS_ORIGINS`; cookie SameSite comes from `COOKIE_SAMESITE` (`lax` default; `none` for unrelated domains, requires `COOKIE_SECURE=true`). Deployment notes are in README.
- **Package manager:** uv (`backend/pyproject.toml` + `uv.lock`). Don't use pip, requirements.txt, or venv activation.
- **OS:** Windows (PowerShell). Paths use `D:\OZREN_Store`.

## Commands
```powershell
docker compose up -d                       # start Postgres (from repo root)
cd backend
uv sync                                    # install dependencies
uv run fastapi dev app/main.py             # API → http://127.0.0.1:8000, docs at /docs
# Frontend: open frontend/index.html in VS Code and click "Go Live" → http://127.0.0.1:5500
#   (.vscode/settings.json sets Live Server's root to /frontend)
uv add <pkg>        /  uv add --dev <pkg>  # add a dependency
uv run pytest                              # run tests
uv run alembic upgrade head                # apply DB migrations (from Phase 2)
uv run alembic revision --autogenerate -m "msg"   # new migration after changing a model
uv run python -m app.scripts.seed          # load sample catalog (safe to re-run)
uv run python -m app.scripts.create_admin  # create/update the admin from ADMIN_* in .env
```
Tests use a rolled-back DB transaction, so they never leave data behind (except `test_two_buyers_cannot_both_get_the_last_pair`, which commits real rows and deletes them in `finally`). Uploads in tests go to `tmp_path` via `settings.media_dir`.

## Layout
- `docker-compose.yml`: postgres (`ozren`/`ozren`, db `ozren`, host port **5433**, because a Windows Postgres service already uses 5432)
- `.env` holds local secrets and is gitignored. **Never read or edit `.env`**: mirror every new setting in `.env.example` and tell the owner what to add.
- `backend/app/`: `main.py` (app, CORS, routers, error handlers, security headers, `/media` mount; it does not serve the frontend), `config.py` (settings from root `.env`), `db.py`, `deps.py` (current user, `require_admin`), `models/`, `schemas/`, `routers/`, `services/`, `scripts/` (`seed`, `create_admin`)
  - Services raise `NotFoundError` / `ConflictError` / `BadRequestError` (`services/errors.py`); `main.py` maps them to 404 / 409 / 400.
  - Routers: `auth`, `catalog` (public), `cart` (`/preview` public, the rest login), `orders`, `admin` (stats + orders), `admin_catalog` (categories/products/variants/images). Admin routers use a router-level `require_admin` dependency.
- `backend/tests/`: shared fixtures in `conftest.py` (`db`, `client`, `shop`, `admin_client`)
- `frontend/`: shop pages (`index`, `shop`, `product`, `cart`, `checkout`, `order`, `orders`, `login`, `signup`, `404`) and `admin/` pages (`login`, `index` dashboard, `orders`, `products`, `product` editor, `categories`)
  - `js/store.js` (Redux cart store + cart operations; pages change the cart only through it), `js/config.js` (`API_BASE`), `js/api.js` (fetch wrapper + `auth`/`cart`/`orders`/`catalog` helpers), `js/ui.js` (shared UI helpers), `js/layout.js` (header/footer, cart badge, current user), `js/pages/<page>.js` (one ES module per page)
  - `js/admin/`: `admin-api.js`, `layout.js` (`requireAdmin()` + sidebar), one module per admin page
  - Always build HTML from data with the `html` tagged template from `ui.js`: it escapes values (XSS-safe). Never put API data into `innerHTML` without it.
  - Tailwind currently loads from the official browser build (`<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4">` in each page). To move to the standalone CLI later, the owner downloads `tailwindcss.exe` themselves, builds `css/output.css` (gitignored), and each page swaps the script tag for `<link rel="stylesheet" href="/css/output.css">`.
- `media/`: uploaded product images, gitignored except `.gitkeep`

## Domain rules
- **Roles:** `user` and `admin`. Public signup always creates `user`. Admins are created only via `uv run python -m app.scripts.create_admin`, which creates/updates the account from `ADMIN_EMAIL`/`ADMIN_PASSWORD` in `.env`. Admins log in on the website at `/admin/login.html` (API `POST /api/auth/admin/login`, admins only). Enforce admin access on the API (`require_admin`), not only in the frontend.
- **Auth:** bcrypt password hashes and a JWT stored in an **httpOnly cookie**, never in localStorage.
- **Catalog:** categories → products → variants (size, color, stock, sku). Carts and orders reference **variant_id**.
- **Carts (Redux on the frontend, Postgres for users):**
  - Guest cart: only in the browser. Redux store in `js/store.js`, persisted to localStorage (`ozren:guest-cart`, `{variantId: qty}`, dropped after 7 days untouched). The server stores nothing for guests; `POST /api/cart/preview` prices it (fixes sold-out/over-stock lines, saves nothing).
  - User cart: `cart_items` table (`user_id`, `variant_id` composite PK, `quantity`), via the login-only `/api/cart` endpoints. The Redux store mirrors the server's answer.
  - On login or signup, the frontend sends the guest cart to `POST /api/cart/merge` (merged capped at stock), then removes it from localStorage.
- **Checkout:** requires login. A guest is redirected to `login.html?next=//.html` and lands back on checkout with the merged cart.
- **Placing an order:** run it in one DB transaction. Lock variants (`SELECT … FOR UPDATE`), re-check stock and prices, create the order and its items (copy `unit_price`), decrement stock, and empty the user's `cart_items` in the same transaction.
- **Payment:** a mock "Pay" step that marks the order `paid`. Stripe test mode may come later.
- **Order statuses:** `pending → paid → shipped`; `pending` or `paid` → `cancelled` (admin). Customers can cancel only `pending` orders. Cancelling restores stock. Pending orders hold their stock until paid or cancelled. Shipping is free.
- **Uploads:** product photos (JPG/PNG/WEBP, max 5 MB) are checked by their first bytes and saved under a random name in `media/products/`.

## Conventions
- Keep route handlers thin. Put logic in `services/`, and use Pydantic schemas for all request and response bodies.
- Every schema change goes through an Alembic migration. Don't use `create_all` in app code.
- Write beginner-friendly code: clear names, and short docstrings or comments that explain *why*.
- Don't commit unless asked.

## Progress
- [x] Phase 1: Setup (docker-compose, uv project, config, health endpoint)
- [x] Phase 2: Database models, Alembic, seed data
- [x] Phase 3: Auth + roles
- [x] Phase 4: Catalog API
- [x] Phase 5: Frontend shop pages
- [x] Phase 6: Cart (originally Redis; replaced by Redux on the frontend + `cart_items` in Postgres)
- [x] Phase 7: Checkout flow + orders
- [x] Phase 8: Admin dashboard
- [x] Phase 9: Polish (favicon, security headers, journey test, README)

Phases 5–9 were built in one go at the owner's request ("make the entire project"); the owner hasn't browser-tested them yet.
