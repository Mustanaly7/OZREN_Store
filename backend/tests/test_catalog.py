"""Tests for the public catalog and the admin catalog API.

The `shop` fixture (in conftest.py) creates its own "zz-test" category and
products (rolled back after), so the seeded shoes don't affect the results.
"""

from conftest import CAT


def slugs(response) -> list[str]:
    return [p["slug"] for p in response.json()["items"]]


# ---------- Public ----------


def test_categories_list(client, shop):
    r = client.get("/api/categories")
    assert r.status_code == 200
    assert CAT in [c["slug"] for c in r.json()]


def test_products_hides_inactive(client, shop):
    r = client.get("/api/products", params={"category": CAT})
    assert r.status_code == 200
    assert set(slugs(r)) == {"zz-cheap", "zz-pricey"}
    assert r.json()["total"] == 2


def test_product_card_fields(client, shop):
    item = client.get("/api/products", params={"category": CAT, "sort": "price_asc"}).json()["items"][0]
    assert item["slug"] == "zz-cheap"
    assert item["price"] == "50.00"  # money is sent as an exact string
    assert item["colors"] == ["Black", "White"]
    assert item["sizes"] == ["42"]  # 43 is sold out, so not listed
    assert item["in_stock"] is True
    assert item["category"]["slug"] == CAT


def test_sorting(client, shop):
    asc = client.get("/api/products", params={"category": CAT, "sort": "price_asc"})
    desc = client.get("/api/products", params={"category": CAT, "sort": "price_desc"})
    assert slugs(asc) == ["zz-cheap", "zz-pricey"]
    assert slugs(desc) == ["zz-pricey", "zz-cheap"]


def test_filters_size_color_price_search(client, shop):
    get = lambda **p: slugs(client.get("/api/products", params={"category": CAT, **p}))  # noqa: E731
    assert get(size="42") == ["zz-cheap"]
    assert get(size="43") == []  # exists but sold out
    assert get(color="black") == ["zz-cheap"]  # color match ignores case
    assert get(min_price="100") == ["zz-pricey"]
    assert get(max_price="100") == ["zz-cheap"]
    assert get(q="mesh") == ["zz-cheap"]  # searches the description too


def test_pagination(client, shop):
    r = client.get("/api/products", params={"category": CAT, "page_size": 1, "page": 2, "sort": "price_asc"})
    body = r.json()
    assert body["total"] == 2 and body["pages"] == 2 and body["page"] == 2
    assert slugs(r) == ["zz-pricey"]
    assert client.get("/api/products", params={"page_size": 1000}).status_code == 422


def test_product_detail(client, shop):
    r = client.get("/api/products/zz-cheap")
    assert r.status_code == 200
    body = r.json()
    assert body["description"] == "light mesh"
    assert {v["sku"] for v in body["variants"]} == {"ZZ-C-42-BLK", "ZZ-C-43-WHT"}


def test_product_detail_404_for_hidden_or_missing(client, shop):
    assert client.get("/api/products/zz-hidden").status_code == 404
    assert client.get("/api/products/does-not-exist").status_code == 404


def test_filters_endpoint(client, shop):
    r = client.get("/api/products/filters")
    assert r.status_code == 200
    body = r.json()
    assert "Black" in body["colors"]
    assert body["sizes"] == sorted(body["sizes"], key=float)


# ---------- Admin: access ----------


def test_admin_catalog_requires_admin(client, shop):
    assert client.get("/api/admin/products").status_code == 401
    client.post("/api/auth/signup", json={"email": "u@example.com", "password": "secret123", "full_name": "U"})
    assert client.post("/api/admin/categories", json={"name": "Hack"}).status_code == 403


# ---------- Admin: categories ----------


def test_admin_category_crud(admin_client, shop):
    r = admin_client.post("/api/admin/categories", json={"name": "ZZ Sandals Summer"})
    assert r.status_code == 201
    cat = r.json()
    assert cat["slug"] == "zz-sandals-summer"  # generated from the name

    r = admin_client.patch(f"/api/admin/categories/{cat['id']}", json={"description": "Hot days"})
    assert r.json()["description"] == "Hot days" and r.json()["name"] == "ZZ Sandals Summer"

    dup = admin_client.post("/api/admin/categories", json={"name": "Other", "slug": "zz-sandals-summer"})
    assert dup.status_code == 409

    assert admin_client.delete(f"/api/admin/categories/{cat['id']}").status_code == 204


def test_admin_cannot_delete_category_with_products(admin_client, shop):
    r = admin_client.delete(f"/api/admin/categories/{shop['category'].id}")
    assert r.status_code == 409


# ---------- Admin: products and variants ----------


def test_admin_list_includes_hidden_and_sold_out(admin_client, shop):
    r = admin_client.get("/api/admin/products", params={"category": CAT})
    assert set(slugs(r)) == {"zz-cheap", "zz-pricey", "zz-hidden"}
    # size filter matches sold-out variants in the admin
    r = admin_client.get("/api/admin/products", params={"category": CAT, "size": "44"})
    assert slugs(r) == ["zz-pricey"]


def test_admin_create_product_with_variants(admin_client, shop):
    r = admin_client.post("/api/admin/products", json={
        "category_id": shop["category"].id,
        "name": "ZZ New Shoe",
        "price": "99.90",
        "variants": [{"size": "41", "color": "Navy", "stock": 3}, {"size": "42", "color": "Navy", "stock": 0}],
    })
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["slug"] == "zz-new-shoe"
    assert body["price"] == "99.90"
    assert len(body["variants"]) == 2
    assert body["variants"][0]["sku"].startswith("OZ-ZZ-NEW-SHOE-41-NAV")
    # It now shows in the shop
    assert admin_client.get("/api/products/zz-new-shoe").status_code == 200


def test_admin_create_product_validation(admin_client, shop):
    base = {"category_id": shop["category"].id, "name": "X", "price": "10.00"}
    assert admin_client.post("/api/admin/products", json={**base, "price": "-1"}).status_code == 422
    assert admin_client.post("/api/admin/products", json={**base, "price": "1.999"}).status_code == 422
    assert admin_client.post("/api/admin/products", json={**base, "slug": "Bad Slug!"}).status_code == 422
    assert admin_client.post("/api/admin/products", json={**base, "category_id": 999999}).status_code == 404
    assert admin_client.post("/api/admin/products", json={**base, "slug": "zz-cheap"}).status_code == 409


def test_admin_update_and_hide_product(admin_client, shop):
    pid = shop["cheap"].id
    r = admin_client.patch(f"/api/admin/products/{pid}", json={"price": "45.50", "is_active": False})
    assert r.status_code == 200
    assert r.json()["price"] == "45.50" and r.json()["is_active"] is False
    assert admin_client.get("/api/products/zz-cheap").status_code == 404  # hidden from shop


def test_admin_variant_crud(admin_client, shop):
    pid = shop["pricey"].id
    r = admin_client.post(f"/api/admin/products/{pid}/variants", json={"size": "45", "color": "Brown", "stock": 2})
    assert r.status_code == 201
    vid = r.json()["id"]

    dup = admin_client.post(f"/api/admin/products/{pid}/variants", json={"size": "45", "color": "brown"})
    assert dup.status_code == 409  # same size/color (case-insensitive)

    r = admin_client.patch(f"/api/admin/variants/{vid}", json={"stock": 25})
    assert r.json()["stock"] == 25
    assert admin_client.patch(f"/api/admin/variants/{vid}", json={"stock": -1}).status_code == 422
    assert admin_client.patch(f"/api/admin/variants/{vid}", json={"sku": "zz-c-42-blk"}).status_code == 409

    assert admin_client.delete(f"/api/admin/variants/{vid}").status_code == 204
    assert admin_client.delete(f"/api/admin/variants/{vid}").status_code == 404


def test_admin_delete_product(admin_client, shop):
    pid = shop["pricey"].id
    assert admin_client.delete(f"/api/admin/products/{pid}").status_code == 204
    assert admin_client.get(f"/api/admin/products/{pid}").status_code == 404
