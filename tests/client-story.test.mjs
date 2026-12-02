import test from "node:test";
import assert from "node:assert/strict";
import { clientHighlights, clientProducts, clientStory } from "../src/lib/client-story.js";

const orders = [
  { id: "o1", order_no: "ORD-0001", order_date: "2026-03-01", created_at: 1, status: "delivered", delivery_date: "2026-03-05", items: [{ product_id: "p1", name: "Plate", qty: 100, unit_price: 5, delivered_qty: 100 }, { name: "Cup", qty: 50, unit_price: 3, delivered_qty: 50, customization: "blue logo" }] },
  { id: "o2", order_no: "ORD-0002", order_date: "2026-03-10", created_at: 2, status: "pending", items: [{ product_id: "p1", name: "Plate", qty: 200, unit_price: 6, delivered_qty: 50 }] },
  { id: "o3", order_no: "ORD-0003", order_date: "2026-03-12", created_at: 3, status: "cancelled", updated_at: new Date(2026, 2, 13, 10).getTime(), items: [{ name: "Bowl", qty: 10, unit_price: 9 }] },
];
const payments = [{ id: "pay1", date: "2026-03-06", amount: 500, method: "cash", order_id: "o1", created_at: 4 }, { id: "pay2", date: "2026-03-11", amount: 100, method: "bkash", created_at: 5 }];

test("products are totalled across orders and cancelled orders are left out", () => {
  const p = clientProducts(orders);
  assert.equal(p.length, 2);
  const plate = p.find((x) => x.name === "Plate");
  assert.equal(plate.ordered, 300);
  assert.equal(plate.delivered, 150);
  assert.equal(plate.pending, 150);
  assert.equal(plate.value, 100 * 5 + 200 * 6);
  assert.equal(plate.ordersCount, 2);
  assert.equal(plate.lastPrice, 6);
  assert.equal(plate.minPrice, 5);
  assert.equal(plate.maxPrice, 6);
  assert.equal(plate.history[0].order_no, "ORD-0002"); // newest first
  assert.ok(!p.some((x) => x.name === "Bowl"));
  assert.equal(p[0].name, "Plate"); // biggest value first
});

test("the same custom name is one product, case-insensitively", () => {
  const p = clientProducts([{ id: "a", order_date: "2026-01-01", items: [{ name: "Mug", qty: 1, unit_price: 1 }] }, { id: "b", order_date: "2026-01-02", items: [{ name: "mug ", qty: 2, unit_price: 1 }] }]);
  assert.equal(p.length, 1);
  assert.equal(p[0].ordered, 3);
});

test("story lists orders, deliveries, payments and cancellations newest first", () => {
  const s = clientStory(orders, payments);
  const kinds = s.map((e) => `${e.kind}:${e.date}`);
  assert.equal(kinds[0], "cancelled:2026-03-13");
  assert.ok(kinds.includes("order:2026-03-12")); // the cancelled order was still placed
  assert.ok(kinds.includes("delivery:2026-03-05"));
  assert.ok(kinds.includes("payment:2026-03-06"));
  assert.equal(s[s.length - 1].kind, "order");
  const dates = s.map((e) => e.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
  const pay = s.find((e) => e.id === "p-pay1");
  assert.equal(pay.title, "Paid towards order ORD-0001");
  assert.equal(s.find((e) => e.id === "p-pay2").title, "Payment on account");
});

test("highlights", () => {
  const h = clientHighlights(orders, clientProducts(orders));
  assert.equal(h.ordersCount, 2);
  assert.equal(h.firstOrder, "2026-03-01");
  assert.equal(h.lastOrder, "2026-03-10");
  assert.equal(h.topProduct.name, "Plate");
  assert.equal(h.totalPieces, 350);
});
