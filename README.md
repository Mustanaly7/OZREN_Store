# OZREN — Shoe Store

A full-stack e-commerce store for a single shoe brand, built as a portfolio project.

**Stack:** FastAPI · SQLAlchemy 2 · Alembic · PostgreSQL 16 · Redis 7 · plain HTML + Tailwind CSS + vanilla JavaScript · uv

## Features

**Shop**
- Browse by category, search, filter by size, color and price, sort, and paginate
- Product pages with color and size pickers and live stock ("Only 2 left!")
- Shopping cart stored in Redis. It works for guests (cookie cart, 7 days) and moves into your account when you log in.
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
- 69 automated tests: they run inside a transaction that is rolled back, with an in-memory Redis

## Run it locally (Windows / PowerShell)

Requirements: [Docker Desktop](https://www.docker.com/products/docker-desktop/) and [uv](https://docs.astral.sh/uv/).

```powershell
# 1. Settings: copy the example and fill in your own values
Copy-Item .env.example .env
#    then edit .env: set JWT_SECRET to a long random string, and ADMIN_EMAIL / ADMIN_PASSWORD

# 2. Start PostgreSQL (port 5433) and Redis (port 6379)
docker compose up -d

# 3. Install, create the tables, add sample shoes, create the admin
cd backend
uv sync
uv run alembic upgrade head
uv run python -m app.scripts.seed
uv run python -m app.scripts.create_admin

# 4. Run
uv run fastapi dev app/main.py
```

| URL | What |
|---|---|
| http://localhost:8000 | The shop |
| http://localhost:8000/admin/ | Admin dashboard (log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`) |
| http://localhost:8000/docs | Interactive API docs |

Run the tests with `uv run pytest`.

> Postgres runs on host port **5433**, not 5432, so it doesn't clash with a locally installed PostgreSQL.

## Project layout

```
backend/
  app/
    main.py          app setup, routers, error handlers, static files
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
