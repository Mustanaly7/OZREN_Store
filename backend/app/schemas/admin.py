from decimal import Decimal

from pydantic import BaseModel

from app.schemas.order import AdminOrderSummary


class LowStockItem(BaseModel):
    variant_id: int
    product_id: int
    product_name: str
    size: str
    color: str
    sku: str
    stock: int


class DashboardStats(BaseModel):
    revenue: Decimal
    orders_total: int
    orders_by_status: dict[str, int]
    products_active: int
    products_total: int
    customers: int
    low_stock: list[LowStockItem]
    recent_orders: list[AdminOrderSummary]
